import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { build, preview } from 'vite'
import { holdFocusCard, launchChromium, showFocusTools } from './lib/browser.mjs'
import { focusTime, prepareMinutes, setPickerMinutes, applyPickerMinutes } from './focus-duration-actions.mjs'
import { checkDurationRuler } from './check-duration-ruler.mjs'
import { checkRemainingTime } from './check-remaining-time.mjs'

const output = path.resolve(process.env.FOCUS_REVIEW_OUTPUT || '.preview/refined-interactions')
const outDir = path.join(output, 'build')
const key = 'whale-focus:snapshot'
const minute = 60_000
const checks = [], errors = []
const check = (name, condition) => { assert.ok(condition, name); checks.push(name); console.log('PASS', name) }
const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' })
const snapshot = page => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key)
const modeButton = (page, name) => button(page.getByRole('group', { name: '计时模式', exact: true }), name)
const restTime = page => button(page, /^调整休息时长/)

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
await build({ build: { outDir } })
const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await launchChromium()
  const version = browser.version()
  const url = `http://127.0.0.1:${server.httpServer.address().port}/clock/`
  // Keep the newer timing, concurrency, expiry and pause-tools behavior under test.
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
  check('Preparation offers exactly focus and rest modes, without old rest presets',
    await page.getByRole('group', { name: '计时模式', exact: true }).getByRole('button').allTextContents().then(labels => labels.join('/') === '专注/休息') &&
    !await page.locator('.fp-rest-choice').count())

  await prepareMinutes(page, 35)
  await focusTime(page).click()
  await dialog.getByRole('slider', { name: '专注时长刻度尺' }).waitFor()
  check('The preparation ruler leaves the scene undimmed and unblurred', await dialog.evaluate(transparentBackdrop))
  await page.screenshot({ path: path.join(output, 'focus-ruler-375.png') })
  await page.keyboard.press('Escape')
  await modeButton(page, '休息').click()
  await button(page, '开始休息').waitFor()
  await restTime(page).click()
  await dialog.getByRole('slider', { name: '休息时长刻度尺' }).waitFor()
  check('Rest uses the same compact ruler with a 90-minute ceiling and no numeric input',
    await dialog.getByRole('slider').getAttribute('aria-valuemax') === '90' && !await dialog.locator('#custom-minutes').count())
  await setPickerMinutes(dialog, 12)
  await page.screenshot({ path: path.join(output, 'rest-ruler-375.png') })
  await applyPickerMinutes(dialog)
  await modeButton(page, '专注').click()
  await button(page, '开始专注').waitFor()
  check('Switching back to focus retains its independently prepared 35 minutes', await digits.innerText() === '35:00' && !(await snapshot(page))?.timer.session)
  await modeButton(page, '休息').click()
  await button(page, '开始休息').waitFor()
  check('Returning to rest retains its independently prepared 12 minutes', await digits.innerText() === '12:00' && !(await snapshot(page))?.timer.session)

  await restTime(page).click()
  await dialog.getByRole('slider').press('End')
  await dialog.getByRole('slider').press('ArrowRight')
  check('The unified rest ruler holds at its upper limit', await dialog.getByRole('slider').getAttribute('aria-valuenow') === '90')
  await applyPickerMinutes(dialog)
  await button(page, '开始休息').click()
  await button(page, '暂停休息').waitFor()
  const longRest = await snapshot(page)
  check('A 90-minute rest starts with the selected duration and preserves configured defaults',
    longRest.timer.session.durationMs === 90 * minute && longRest.settings.durationsMinutes.shortBreak === 5 && longRest.settings.durationsMinutes.longBreak === 15)
  await button(page, '结束休息').click()
  await button(page, '开始专注').waitFor()

  await prepareMinutes(page, 7)
  await button(page, '开始专注').click()
  await button(page, '暂停专注').waitFor()
  const focusId = (await snapshot(page)).timer.session.id
  check('Focus start captures its one-off seven-minute duration', (await snapshot(page)).timer.session.durationMs === 7 * minute)
  const nightModeContrast = await page.getByRole('group', { name: '计时模式', exact: true }).getByRole('button').evaluateAll(sceneTextContrast)
  check(`Night-scene mode labels retain readable contrast, including inactive opacity (${nightModeContrast.map(value => value.toFixed(2)).join(', ')})`,
    nightModeContrast.length === 2 && nightModeContrast.every(value => value >= 4.5))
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

  // A prepared long break can come from the established cadence without a local ruler edit.
  const longBreakContext = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  const longBreakPage = await longBreakContext.newPage()
  longBreakPage.setDefaultTimeout(7000)
  longBreakPage.on('pageerror', error => errors.push(error.message))
  longBreakPage.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  const longBreakReady = { ...saved, timer: { ...saved.timer, phase: 'longBreak', session: null, completedFocusCount: 4 },
    restSuggestionSessionId: null, lastRestEnd: null, scenes: { ...saved.scenes, lastEnded: null } }
  await longBreakPage.addInitScript(({ key, fixture }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(fixture))
  }, { key, fixture: longBreakReady })
  await longBreakPage.goto(url)
  await button(longBreakPage, '开始休息').waitFor()
  check('A prepared long break begins at its configured 15 minutes',
    await longBreakPage.locator('.fp-digits').innerText() === '15:00' && (await snapshot(longBreakPage)).timer.phase === 'longBreak')
  await modeButton(longBreakPage, '专注').click()
  await button(longBreakPage, '开始专注').waitFor()
  await modeButton(longBreakPage, '休息').click()
  await button(longBreakPage, '开始休息').waitFor()
  check('Switching away from an unedited long break and back preserves its 15 minutes and phase',
    await longBreakPage.locator('.fp-digits').innerText() === '15:00' &&
    (await snapshot(longBreakPage)).timer.phase === 'longBreak' && !(await snapshot(longBreakPage)).timer.session)
  await button(longBreakPage, '开始休息').click()
  await button(longBreakPage, '暂停休息').waitFor()
  const startedLongBreak = await snapshot(longBreakPage)
  check('That returning long break starts with the retained long-break phase and 15-minute duration',
    startedLongBreak.timer.phase === 'longBreak' && startedLongBreak.timer.session.durationMs === 15 * minute)
  await longBreakContext.close()
  check('The refinement flow has no browser runtime or console errors', errors.length === 0)
  await context.close()
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ browser: `Chromium ${version}`, checks, errors, physicalDevice: false }, null, 2))
  console.log(`Completed ${checks.length} production-browser checks. Evidence: ${output}`)
} finally {
  if (browser) await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
