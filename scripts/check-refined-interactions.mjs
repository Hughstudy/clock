import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { build, preview } from 'vite'
import { holdFocusCard, launchChromium, showFocusTools } from './lib/browser.mjs'
import { focusTime, prepareMinutes, setPickerMinutes, applyPickerMinutes } from './focus-duration-actions.mjs'
import { checkTideSound } from './check-tide-sound.mjs'
import { checkTide } from './check-tide.mjs'
import { checkDurationRuler } from './check-duration-ruler.mjs'
import { checkRemainingTime } from './check-remaining-time.mjs'

const output = path.resolve(process.env.FOCUS_REVIEW_OUTPUT || '.preview/refined-interactions')
const outDir = path.resolve(process.env.FOCUS_REVIEW_BUILD_DIR || path.join(output, 'build'))
const key = 'whale-focus:snapshot'
const minute = 60_000
const checks = [], errors = []
const check = (name, condition) => { assert.ok(condition, name); checks.push(name); console.log('PASS', name) }
const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' })
const snapshot = page => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key)
const guide = page => button(page, '潮汐呼吸')
const legacyRest = page => button(page, /^(选择休息|开始休息|返回专注|计时休息|调整休息时长)/)

const transparentBackdrop = element => {
  const style = getComputedStyle(element, '::backdrop')
  const canvas = document.createElement('canvas'), paint = canvas.getContext('2d')
  paint.fillStyle = style.backgroundColor
  paint.fillRect(0, 0, 1, 1)
  return paint.getImageData(0, 0, 1, 1).data[3] === 0 && style.backgroundImage === 'none' && style.backdropFilter === 'none'
}

// Measure rendered colors, including label opacity, against the scene's visible solid background.
const sceneTextContrast = elements => {
  const paint = document.createElement('canvas').getContext('2d')
  const rgba = value => {
    paint.clearRect(0, 0, 1, 1)
    paint.fillStyle = value
    paint.fillRect(0, 0, 1, 1)
    return [...paint.getImageData(0, 0, 1, 1).data]
  }
  const scene = getComputedStyle(document.querySelector('.fp-scene'))
  const background = rgba(scene.backgroundColor)
  const luminance = rgb => rgb.slice(0, 3).map(channel => channel / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0)
  return elements.map(element => {
    if (background[3] !== 255 || scene.backgroundImage !== 'none') return 0
    const color = rgba(getComputedStyle(element).color)
    let alpha = color[3] / 255
    for (let node = element; node; node = node.parentElement) alpha *= Number(getComputedStyle(node).opacity)
    const ink = color.slice(0, 3).map((channel, index) => alpha * channel + (1 - alpha) * background[index])
    const first = luminance(ink), second = luminance(background)
    return (Math.max(first, second) + .05) / (Math.min(first, second) + .05)
  })
}

process.env.BASE_PATH = '/clock/'
await mkdir(output, { recursive: true })
if (!process.env.FOCUS_REVIEW_BUILD_DIR) await build({ build: { outDir } })
const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await launchChromium()
  const version = browser.version()
  const url = `http://127.0.0.1:${server.httpServer.address().port}/clock/`
  // Keep the newer timing, concurrency, expiry and pause-tools behavior under test.
  await checkTide(browser, url, check)
  await checkTideSound(browser, url, check)
  await checkRemainingTime(browser, url, check, output)
  holdFocusCard(browser)
  await checkDurationRuler(browser, url, check)

  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, reducedMotion: 'reduce', timezoneId: 'UTC' })
  context.on('page', page => {
    page.setDefaultTimeout(7000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  })
  const page = await context.newPage()
  await page.clock.setFixedTime(new Date('2026-12-02T22:00:00Z'))
  const digits = page.locator('.fp-digits')
  const dialog = page.getByRole('dialog')
  await page.goto(url)
  await button(page, '开始专注').waitFor()
  check('Focus preparation offers the one-minute guide without a rest picker, top mode switch or duration presets',
    await page.locator('.fp-controls button').count() === 2 && await guide(page).isVisible() &&
    (await guide(page).innerText()).includes('1 分钟') && !await legacyRest(page).count() &&
    !await page.getByRole('group', { name: '计时模式', exact: true }).count() &&
    !await page.locator('.fp-modes, .fp-rest-choice').count())

  await prepareMinutes(page, 35)
  await focusTime(page).click()
  await dialog.getByRole('slider', { name: '专注时长刻度尺' }).waitFor()
  check('The preparation ruler leaves the scene undimmed and unblurred', await dialog.evaluate(transparentBackdrop))
  await page.screenshot({ path: path.join(output, 'focus-ruler-375.png') })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  check('Dismissing the ruler keeps the 35-minute focus ready and idle', await digits.innerText() === '35:00' && !(await snapshot(page))?.timer.session)
  await guide(page).click()
  await button(page, '暂停引导').waitFor()
  const guided = await snapshot(page)
  check('One tap starts a fixed one-minute guide without editing the default lengths',
    guided.timer.phase === 'shortBreak' && guided.timer.session.durationMs === minute && guided.timer.session.status === 'running' &&
    guided.settings.durationsMinutes.shortBreak === 5 && guided.settings.durationsMinutes.longBreak === 15 &&
    await digits.innerText() === '01:00' && await page.locator('.tide-guide').isVisible() &&
    !await page.locator('.fp-clock-edit').count() && !await dialog.count())
  await page.screenshot({ path: path.join(output, 'tide-375.png') })
  await button(page, '结束引导').click()
  await button(page, '开始专注').waitFor()
  const guideEnded = await snapshot(page)
  check('Ending the guide returns to idle focus with one rest memory and no focus credit',
    !guideEnded.timer.session && guideEnded.restMemories.length === 1 && guideEnded.restMemories[0].sessionId === guided.timer.session.id &&
    !guideEnded.records.length && !guideEnded.participations.length && !await button(page, '好呀').count())

  await prepareMinutes(page, 7)
  await button(page, '开始专注').click()
  await button(page, '暂停专注').waitFor()
  const focusId = (await snapshot(page)).timer.session.id
  check('Focus start captures its one-off seven-minute duration', (await snapshot(page)).timer.session.durationMs === 7 * minute)
  check('An active focus has no top mode switch or preparation action',
    !await page.getByRole('group', { name: '计时模式', exact: true }).count() && !await legacyRest(page).count() && !await guide(page).count())
  await showFocusTools(page)
  await button(page, '记下想法').click()
  const note = page.locator('#thought-text')
  const save = dialog.locator('button[type="submit"]')
  await note.waitFor()
  check('The note leaves the scene undimmed and unblurred', await dialog.evaluate(transparentBackdrop))
  check('The note keeps text clear of the close control',
    await note.evaluate(element => parseFloat(getComputedStyle(element).paddingInlineEnd) >= 32))
  check('The compact note starts empty, cannot save whitespace, and offers a quiet review action',
    await note.inputValue() === '' && await save.isDisabled() && await button(dialog, '回顾').isVisible())
  await note.fill('   ')
  check('Whitespace does not enable saving', await save.isDisabled())
  const text = '把刚刚想到的点子留到休息后。'
  await note.fill(text)
  await page.waitForFunction(({ key, text }) => JSON.parse(localStorage.getItem(key))?.thoughtDraft?.text === text, { key, text })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  // Closing retires the editor's presentation-only history entry asynchronously.
  await page.waitForFunction(() => history.state?.clockFocusTask !== true)
  await page.reload()
  await button(page, '继续专注').waitFor()
  await showFocusTools(page)
  await button(page, '记下想法').click()
  await note.waitFor()
  check('Closing and reloading preserve the original note draft without opening a replace-draft prompt',
    await note.inputValue() === text && !await dialog.locator('.thought-switch').count() && (await snapshot(page)).timer.session.id === focusId)

  for (const [width, height, font] of [[320, 568, ''], [375, 812, ''], [430, 932, ''], [320, 568, '200%']]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(size => { document.documentElement.style.fontSize = size }, font)
    await page.waitForTimeout(250)
    await save.scrollIntoViewIfNeeded()
    const reachable = await save.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
      return element.contains(hit) && bounds.width >= 44 && bounds.height >= 44 && bounds.left >= 0 && bounds.right <= innerWidth + 1 &&
        bounds.top >= 0 && bounds.bottom <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth
    })
    check(`The note at ${width}×${height} ${font || 'default'} text keeps its draft and reachable save action`, await note.inputValue() === text && reachable)
    const clearClockAndClose = await dialog.evaluate(panel => {
      const box = panel.getBoundingClientRect()
      const clock = document.querySelector('.fp-digits').getBoundingClientRect()
      const close = panel.querySelector('.focus-panel__header button')
      const target = close.getBoundingClientRect()
      const hit = document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2)
      const overlaps = box.left < clock.right && box.right > clock.left && box.top < clock.bottom && box.bottom > clock.top
      return !overlaps && clock.width > 0 && clock.height > 0 && clock.top >= 0 && clock.bottom <= innerHeight &&
        close.contains(hit) && target.width >= 44 && target.height >= 44 && target.left >= 0 && target.right <= innerWidth + 1 &&
        target.top >= 0 && target.bottom <= innerHeight + 1
    })
    check(`The note at ${width}×${height} ${font || 'default'} text leaves the clock clear and close action reachable`, clearClockAndClose)
    if (font) {
      const [phaseContrast] = await page.locator('.fp-clock-phase').evaluateAll(sceneTextContrast)
      check(`The enlarged phase text stays readable against its background (${phaseContrast.toFixed(2)}:1)`, phaseContrast >= 4.5)
    }
    await page.screenshot({ path: path.join(output, `note-${width}-${font ? 'large' : 'default'}.png`) })
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = '' })
  await page.setViewportSize({ width: 375, height: 812 })
  await save.click()
  await page.waitForFunction(({ key, text }) => JSON.parse(localStorage.getItem(key))?.thoughts.some(note => note.text === text), { key, text })
  await dialog.waitFor({ state: 'hidden' })
  const saved = await snapshot(page)
  const thought = saved.thoughts.find(entry => entry.text === text)
  check('Saving a note records it once with its original session, then closes only after persistence succeeds',
    saved.thoughts.filter(entry => entry.text === text).length === 1 && thought.sessionId === focusId &&
    saved.timer.session.id === focusId && saved.timer.session.status === 'paused' && !saved.thoughtDraft)
  await showFocusTools(page)
  await button(page, '记下想法').click()
  check('A new note is empty after the prior note was saved', await note.inputValue() === '')
  await button(dialog, '回顾').click()
  await page.getByRole('tab', { name: '想法', exact: true }).click()
  await page.getByText(text, { exact: true }).waitFor()
  check('Review reaches the saved text without resuming or ending the current session',
    (await snapshot(page)).timer.session.id === focusId && (await snapshot(page)).timer.session.status === 'paused')
  await page.screenshot({ path: path.join(output, 'note-review.png') })

  // Older profiles retain their configurable rest durations and four-focus cadence for compatibility.
  const inherited = { ...guideEnded, settings: { ...guideEnded.settings,
    durationsMinutes: { focus: 25, shortBreak: 8, longBreak: 23 } } }
  const preserved = state => state.settings.durationsMinutes.focus === 25 && state.settings.durationsMinutes.shortBreak === 8 &&
    state.settings.durationsMinutes.longBreak === 23
  const loadProfile = async (page, fixture) => {
    page.setDefaultTimeout(7000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.addInitScript(({ key, fixture }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(fixture))
    }, { key, fixture })
    await page.goto(url)
    await button(page, '开始专注').waitFor()
  }
  const cadencePage = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  await cadencePage.clock.install({ time: new Date('2026-12-02T22:01:00Z') })
  await loadProfile(cadencePage, inherited)
  await prepareMinutes(cadencePage, 1)
  for (let n = 1; n <= 4; n++) {
    await button(cadencePage, '开始专注').click()
    await button(cadencePage, '暂停专注').waitFor()
    await cadencePage.clock.fastForward(minute + 100)
    await button(cadencePage, '开始专注').waitFor()
    await button(cadencePage, '好呀').waitFor()
    const ended = await snapshot(cadencePage)
    check(`Focus ${n} retains the cadence marker and waits for an explicit choice`,
      !ended.timer.session && ended.timer.phase === (n === 4 ? 'longBreak' : 'shortBreak') &&
      ended.timer.completedFocusCount === n && ended.records.length === n && ended.restMemories.length === inherited.restMemories.length &&
      preserved(ended) && await guide(cadencePage).isVisible() && await button(cadencePage, '先不用').isVisible())
  }
  await cadencePage.clock.fastForward(minute + 100)
  const fourth = await snapshot(cadencePage)
  check('Leaving the fourth result alone for a minute starts no timer and creates no additional memory',
    !fourth.timer.session && fourth.timer.phase === 'longBreak' && fourth.records.length === 4 &&
    fourth.restMemories.length === inherited.restMemories.length && preserved(fourth))
  await button(cadencePage, '好呀').click()
  await button(cadencePage, '暂停引导').waitFor()
  const accepted = await snapshot(cadencePage)
  check('Accepting the fourth invitation starts one fixed minute and preserves both legacy durations',
    accepted.timer.phase === 'shortBreak' && accepted.timer.session.durationMs === minute && accepted.timer.completedFocusCount === 4 &&
    accepted.records.length === 4 && accepted.participations.length === 4 && preserved(accepted))
  await cadencePage.close()

  const longBreakPage = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  await loadProfile(longBreakPage, { ...fourth, restSuggestionSessionId: null, lastFocusMinutes: null })
  check('An older prepared long break opens idle focus without resurrecting a result or rest picker',
    await longBreakPage.locator('.fp-digits').innerText() === '25:00' && !(await snapshot(longBreakPage)).timer.session &&
    !await longBreakPage.locator('.fp-result').count() && !await legacyRest(longBreakPage).count() && await guide(longBreakPage).isVisible())
  await guide(longBreakPage).click()
  await button(longBreakPage, '暂停引导').waitFor()
  const startedGuide = await snapshot(longBreakPage)
  check('Even a previously prepared long break opens the fixed guide without changing its saved defaults',
    startedGuide.timer.phase === 'shortBreak' && startedGuide.timer.session.durationMs === minute && preserved(startedGuide))
  await longBreakPage.close()

  const resultContext = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  const resultPage = await resultContext.newPage()
  resultPage.setDefaultTimeout(7000)
  resultPage.on('pageerror', error => errors.push(error.message))
  resultPage.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await resultPage.clock.install({ time: new Date('2026-12-02T22:00:00Z') })
  await resultPage.goto(url)
  for (const reason of ['manual', 'deadline']) {
    await prepareMinutes(resultPage, 1)
    await button(resultPage, '开始专注').click()
    await button(resultPage, '暂停专注').waitFor()
    const sessionId = (await snapshot(resultPage)).timer.session.id
    if (reason === 'manual') {
      await resultPage.clock.fastForward(15_000)
      await button(resultPage, '结束专注').click()
      await button(resultPage.getByRole('dialog'), '确认结束').click()
    } else await resultPage.clock.fastForward(minute + 100)
    await button(resultPage, '开始专注').waitFor()
    const ended = await snapshot(resultPage)
    const records = ended.records.filter(record => record.sessionId === sessionId)
    const receipt = await resultPage.locator('.fp-result').innerText()
    check(`A ${reason} ending stays idle with one real receipt and an editable next-focus clock`,
      !ended.timer.session && records.length === 1 && records[0].endReason === reason && records[0].elapsedMs > 0 &&
      (reason !== 'deadline' || records[0].elapsedMs === minute) &&
      await guide(resultPage).isVisible() && !await legacyRest(resultPage).count() &&
      await resultPage.locator('.fp-controls button').count() === 2 && !await resultPage.locator('.fp-rest-duration').count() &&
      await resultPage.locator('.fp-primary .btn-primary').count() === 1 &&
      await button(resultPage, '开始专注').evaluate(element => element.classList.contains('btn-primary')) &&
      !await button(resultPage, '准备专注').count() && await focusTime(resultPage).isVisible() &&
      await resultPage.locator('.fp-digits').innerText() === '01:00' &&
      await resultPage.locator('.fp-status .fp-result').count() === 1 &&
      await guide(resultPage).evaluate(element => !element.classList.contains('btn-primary')) &&
      !await resultPage.locator('.fp-modes').count() &&
      !await resultPage.getByRole('group', { name: '计时模式', exact: true }).count())

    const invitation = resultPage.getByRole('group', { name: '要一起调息一分钟吗？', exact: true })
    await invitation.waitFor()
    check(`A ${reason} ending asks before starting a guide and keeps both responses available`,
      await button(invitation, '好呀').isVisible() && await button(invitation, '先不用').isVisible() &&
      !ended.restMemories.length && !ended.timer.session)
    for (const [width, height, font] of [[320, 568, ''], [375, 812, ''], [430, 932, ''], [320, 568, '125%'], [320, 568, '200%']]) {
      await resultPage.setViewportSize({ width, height })
      await resultPage.evaluate(size => { document.documentElement.style.fontSize = size }, font)
      await resultPage.clock.runFor(350)
      const result = resultPage.locator('.fp-result')
      await result.scrollIntoViewIfNeeded()
      const receiptLayout = await result.evaluate(element => {
        const title = element.querySelector('.fp-result__label')
        const details = element.querySelector('.fp-result__details')
        const home = element.closest('.home')
        const textBox = node => {
          const range = document.createRange()
          range.selectNodeContents(node)
          return range.getBoundingClientRect()
        }
        const label = textBox(title), value = textBox(details)
        const holder = element.getBoundingClientRect()
        const plate = element.closest('.fp-plate').getBoundingClientRect()
        const controls = home.querySelector('.fp-controls').getBoundingClientRect()
        const aligned = holder.bottom <= controls.top + 1 && label.left >= holder.left - 1 &&
          Math.max(label.right, value.right) <= Math.min(holder.right, plate.right) + 1
        return title.textContent === '上一段计时' && details.textContent.includes('已保存') &&
          Math.abs(label.left - value.left) <= 1 && label.bottom <= value.top + 1 &&
          label.top >= plate.top - 1 && value.bottom <= Math.min(plate.bottom, holder.bottom) + 1 && aligned
      })
      check(`The ${reason} receipt at ${width}×${height} ${font || 'default'} text shows its label above elapsed time and save state clear of the controls`, receiptLayout)
      const targets = [button(resultPage, '开始专注'), guide(resultPage), button(invitation, '好呀'), button(invitation, '先不用')]
      let reachable = true
      for (const target of targets) {
        await target.scrollIntoViewIfNeeded()
        reachable &&= await target.evaluate(element => {
          const box = element.getBoundingClientRect()
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          const content = document.createRange()
          content.selectNodeContents(element)
          const label = content.getBoundingClientRect()
          return element.contains(hit) && box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= innerWidth + 1 &&
            box.top >= 0 && box.bottom <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth &&
            label.left >= box.left - 1 && label.right <= box.right + 1
        })
      }
      const visibleChoices = resultPage.getByRole('button', { name: /^(开始专注|潮汐呼吸|好呀|先不用)$/ })
      const separated = await visibleChoices.evaluateAll(elements => {
        const boxes = elements.map(element => element.getBoundingClientRect())
        return boxes.length === 4 && boxes.every((box, index) => boxes.slice(index + 1).every(other =>
          box.right <= other.left + 1 || other.right <= box.left + 1 || box.bottom <= other.top + 1 || other.bottom <= box.top + 1))
      })
      const measure = () => visibleChoices.or(resultPage.locator('.tab-bar')).evaluateAll(elements => ({
        height: document.scrollingElement.scrollHeight,
        boxes: elements.flatMap(element => { const box = element.getBoundingClientRect(); return [box.x, box.y, box.width, box.height] }),
      }))
      const before = await measure()
      await resultPage.clock.runFor(1000)
      const after = await measure()
      const current = await snapshot(resultPage)
      check(`The ${reason} result at ${width}×${height} ${font || 'default'} text keeps labels contained and choices stable without auto-starting`,
        reachable && separated && before.height === after.height && before.boxes.every((value, index) => Math.abs(value - after.boxes[index]) <= 1) &&
        !current.timer.session && !current.restMemories.length && current.records.filter(record => record.sessionId === sessionId).length === 1 &&
        await resultPage.locator('.fp-result').innerText() === receipt)
      if (width === 375 || font) await resultPage.screenshot({ path: path.join(output, `result-${reason}-${width}-${font ? font.replace('%', 'percent') : 'default'}.png`) })
    }
    await resultPage.evaluate(() => { document.documentElement.style.fontSize = '' })
    await resultPage.setViewportSize({ width: 375, height: 812 })
    const nextFocusMinutes = reason === 'manual' ? 7 : 9
    const guideButton = resultPage.locator('.fp-start-optional-rest')
    const guideLabel = await guideButton.innerText()
    await focusTime(resultPage).click()
    const focusPicker = resultPage.getByRole('dialog')
    await setPickerMinutes(focusPicker, nextFocusMinutes)
    check(`A ${reason} result's focus preview changes only the next-focus clock`,
      await focusPicker.getByRole('slider', { name: '专注时长刻度尺' }).getAttribute('aria-valuenow') === String(nextFocusMinutes) &&
      await resultPage.locator('.fp-digits').innerText() === `0${nextFocusMinutes}:00` &&
      await guideButton.innerText() === guideLabel && await resultPage.locator('.fp-result').innerText() === receipt)
    await applyPickerMinutes(focusPicker)
    const prepared = await snapshot(resultPage)
    check(`Editing the next focus after a ${reason} end leaves the result, stored phase and cadence intact`,
      !prepared.timer.session && prepared.timer.phase === ended.timer.phase && prepared.timer.completedFocusCount === ended.timer.completedFocusCount &&
      prepared.records.length === ended.records.length && prepared.restSuggestionSessionId === ended.restSuggestionSessionId &&
      await resultPage.locator('.fp-result').innerText() === receipt)
    await button(resultPage, '开始专注').click()
    await button(resultPage, '暂停专注').waitFor()
    const started = await snapshot(resultPage)
    check(`One click after a ${reason} end starts exactly one new focus with the selected ${nextFocusMinutes} minutes`,
      started.timer.phase === 'focus' && started.timer.session.id !== sessionId && started.timer.session.durationMs === nextFocusMinutes * minute &&
      started.participations.length === prepared.participations.length + 1 && started.records.length === prepared.records.length &&
      started.records.filter(record => record.sessionId === sessionId).length === 1 && !await resultPage.locator('.fp-result').count())
    // Finish this explicitly started session so the next branch begins from an idle result.
    await resultPage.clock.fastForward(1000)
    await button(resultPage, '结束专注').click()
    await button(resultPage.getByRole('dialog'), '确认结束').click()
    await button(resultPage, '开始专注').waitFor()
  }
  const beforeOptionalRest = await snapshot(resultPage)
  const optionalReceipt = await resultPage.locator('.fp-result').innerText()
  const nextClock = await resultPage.locator('.fp-digits').innerText()
  await button(resultPage, '先不用').click()
  const declined = await snapshot(resultPage)
  check('Declining preserves the idle next-focus clock, saved receipt and optional guide',
    !declined.timer.session && await resultPage.locator('.fp-digits').innerText() === nextClock &&
    await resultPage.locator('.fp-result').innerText() === optionalReceipt && declined.records.length === beforeOptionalRest.records.length &&
    declined.restMemories.length === beforeOptionalRest.restMemories.length && !await button(resultPage, '好呀').count() &&
    await guide(resultPage).isVisible())
  await guide(resultPage).click()
  await button(resultPage, '暂停引导').waitFor()
  const rest = await snapshot(resultPage)
  check('Choosing the guide after declining starts one minute without changing focus records',
    rest.timer.session.durationMs === minute && rest.timer.phase === 'shortBreak' && rest.records.length === beforeOptionalRest.records.length &&
    rest.participations.length === beforeOptionalRest.participations.length && rest.timer.completedFocusCount === beforeOptionalRest.timer.completedFocusCount)
  await resultContext.close()
  check('The refinement flow has no browser runtime or console errors', errors.length === 0)
  await context.close()
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ browser: `Chromium ${version}`, checks, errors, physicalDevice: false }, null, 2))
  console.log(`Completed ${checks.length} production-browser checks. Evidence: ${output}`)
} finally {
  if (browser) await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
