import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { holdFocusCard, launchChromium, showFocusTools } from './lib/browser.mjs'
import { build, preview } from 'vite'
import { setPickerMinutes } from './focus-duration-actions.mjs'

const output = path.resolve(process.env.PANEL_REVIEW_OUTPUT || '.preview/v35-panels')
const outDir = path.join(output, 'build')
const checks = []
const errors = []
const check = (name, condition) => { assert.ok(condition, name); checks.push(name); console.log(`PASS ${name}`) }
const button = (page, name) => page.getByRole('button', { name, exact: true })
const dialog = page => page.getByRole('dialog')
const catalog = JSON.parse(await readFile('src/data/encouragement.zh-CN.json', 'utf8'))
const interruptedPool = catalog.entries.filter(e => e.pool === 'ASKB')
const longest = interruptedPool.reduce((a, b) => a.text.length >= b.text.length ? a : b)
const interruptedLine = longest.text
// Fix only the feedback entropy for this geometry fixture. The ordinary flow
// suite uses real entropy. Starting draws STA, the request draws ASKG, then changing category draws ASKB.
const advance = seed => (Math.imul(seed, 1664525) + 1013904223) >>> 0
let speechSeed = 0
while (Math.floor(advance(advance(advance(speechSeed))) / 0x1_0000_0000 * interruptedPool.length) !== interruptedPool.indexOf(longest)) speechSeed++
async function speechAtHead(page, speech) {
  const bubble = await speech.boundingBox(), head = await page.locator('.fp-art [data-part="tuft"]').boundingBox()
  const tail = await speech.evaluate(element => {
    const style = getComputedStyle(element, '::after'), left = parseFloat(style.left)
    return { left, right: left + parseFloat(style.width), height: parseFloat(style.height) }
  })
  const gap = head.y - (bubble.y + bubble.height), headX = head.x + head.width / 2
  return gap - tail.height >= -1 && gap - tail.height <= 12 && tail.height > 0 &&
    headX >= bubble.x + tail.left - 3 && headX <= bubble.x + tail.right + 3
}
async function headSizedReader(page, reader) {
  const speech = page.locator('.fp-companion-speech[data-visible="true"]')
  for (let draw = 0; !await speech.count() && draw < 128; draw++) {
    assert.equal(await reader.getAttribute('data-location'), 'plate', 'A long phrase must use the existing complete reader')
    assert.ok(await reader.locator('.fp-reader-quote').evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1),
      'A phrase must remain complete before changing to the head geometry fixture')
    await button(reader, '换一句鼓励').click()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
  assert.equal(await speech.count(), 1, 'A head-sized phrase must remain available at the original viewport')
  return speech
}
async function inViewAndHit(target) {
  return target.evaluate(element => {
    const rect = element.getBoundingClientRect(), viewport = window.visualViewport
    const top = viewport?.offsetTop ?? 0, bottom = top + (viewport?.height ?? innerHeight)
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
    const hit = document.elementFromPoint(x, y)
    return rect.top >= top - 1 && rect.bottom <= bottom + 1 && rect.left >= -1 && rect.right <= innerWidth + 1 && !!hit && (hit === element || element.contains(hit))
  })
}
async function tabTo(page, target) {
  for (let i = 0; i < 25; i++) {
    if (await target.evaluate(element => document.activeElement === element)) return true
    await page.keyboard.press('Tab')
    if (await dialog(page).count() && await dialog(page).getAttribute('aria-modal') === 'true') {
      assert.ok(await dialog(page).evaluate(element => element.contains(document.activeElement)), 'Modal Tab must stay inside the current panel')
    }
  }
  return false
}

function focusBounds(page) {
  return page.evaluate(() => [...document.querySelectorAll('.fp-digits, .fp-controls button, .tab-bar button')].map(element => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return [x, y, width, height]
  }).flat())
}
function sameBounds(before, after) {
  return before.length === after.length && before.every((value, i) => Math.abs(value - after[i]) <= 1)
}

process.env.BASE_PATH = '/clock/'
await mkdir(output, { recursive: true })
await build({ build: { outDir } })
const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
const url = `http://127.0.0.1:${server.httpServer.address().port}/clock/`
let browser
try {
  browser = holdFocusCard(await launchChromium())
  for (const [width, height, font] of [[320, 568, 16], [320, 812, 16], [320, 568, 32], [320, 850, 32], [375, 812, 16], [375, 667, 18], [375, 812, 32], [568, 320, 32], [850, 320, 32], [430, 932, 16], [430, 932, 32]]) {
    const name = `${width}x${height}-${font / 16 * 100}percent`
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
    await context.addInitScript(seed => {
      const uuid = crypto.randomUUID.bind(crypto)
      const prefix = seed.toString(16).padStart(8, '0')
      // Retain random UUID suffixes so session, thought and operation IDs stay unique.
      crypto.randomUUID = () => prefix + uuid().slice(8)
    }, speechSeed)
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    page.on('pageerror', error => errors.push(`${name}: ${error.message}`))
    await page.goto(url)
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, font)
    await page.evaluate(async () => {
      await document.fonts.ready
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    })
    const clock = page.getByRole('button', { name: /^调整专注时长/ })
    const clockBefore = await clock.boundingBox()
    const scroll = () => page.evaluate(() => [scrollX, scrollY, document.querySelector('.fp-plate').scrollTop])
    const originalScroll = await scroll()
    const art = page.locator('.fp-art')
    const artBefore = await art.boundingBox()
    check(`${name}: the time and pencil share an accessible 44px target`, clockBefore.width >= 44 && clockBefore.height >= 44)
    await clock.click()
    const duration = page.getByRole('dialog', { name: '调专注时长' })
    const pop = await duration.boundingBox()
    if (artBefore) {
      const artDuring = await art.boundingBox()
      check(`${name}: opening the ruler preserves the visible companion and room`, artDuring &&
        sameBounds(Object.values(artBefore), Object.values(artDuring)))
    }
    check(`${name}: the picker opens in the top layer without moving the Focus screen`, await duration.evaluate(el => el.matches(':modal')) &&
      sameBounds(originalScroll, await scroll()))
    if (height > width && font < 32) {
      check(`${name}: the ruler opens directly below the clock`, pop.y >= clockBefore.y + clockBefore.height - 1 &&
        pop.y - clockBefore.y - clockBefore.height <= 8 && Math.abs(pop.x + pop.width / 2 - clockBefore.x - clockBefore.width / 2) <= 1)
    }
    await page.screenshot({ path: path.join(output, `${name}-duration.png`) })
    check(`${name}: the duration completion control is visible and hit-testable`, await inViewAndHit(button(duration, '完成时长调整')))
    await setPickerMinutes(duration, 31)
    const applyDuration = button(duration, '完成时长调整')
    check(`${name}: keyboard reaches a hit-testable duration apply control`, await tabTo(page, applyDuration) && await inViewAndHit(applyDuration))
    await page.keyboard.press('Enter')
    await duration.waitFor({ state: 'detached' })
    const after = await clock.boundingBox()
    check(`${name}: applying restores the clock target and scroll position`, Math.abs(clockBefore.y - after.y) < 1 &&
      Math.abs(clockBefore.x + clockBefore.width / 2 - after.x - after.width / 2) < 1 && sameBounds(originalScroll, await scroll()) &&
      await clock.evaluate(el => el === document.activeElement))
    check(`${name}: applying the duration closes the panel without starting`, await page.getByRole('button', { name: '调整专注时长，当前 31 分钟' }).isVisible() &&
      await page.evaluate(() => !JSON.parse(localStorage.getItem('whale-focus:snapshot'))?.timer.session))
    const menu = await showFocusTools(page)
    for (const name of ['给我一句鼓励', '留个标记', '记下想法']) {
      const option = button(menu, name)
      await option.scrollIntoViewIfNeeded()
      const box = await option.boundingBox()
      check(`${width}px: ${name} is fully reachable in the paused chooser`, box.width >= 44 && box.height >= 44 && await inViewAndHit(option))
    }
    await button(menu, '记下想法').click()
    await page.locator('#thought-text').fill(`可保存的测试想法 ${name}`)
    await page.screenshot({ path: path.join(output, `${name}-editor.png`) })
    const frame = await dialog(page).boundingBox()
    check(`${name}: panel stays inside viewport`, frame && frame.y >= -1 && frame.y + frame.height <= height + 1)
    check(`${name}: close is visible and unobscured`, await inViewAndHit(dialog(page).locator('.focus-panel__header button')))
    check(`${name}: no horizontal page or panel overflow`, await page.evaluate(() => {
      const body = document.querySelector('.focus-panel__body')
      return document.documentElement.scrollWidth <= innerWidth + 1 && body.scrollWidth <= body.clientWidth + 1
    }))
    if (await dialog(page).getAttribute('aria-modal') === 'true') {
      await page.evaluate(() => document.querySelector('.fp-primary button').focus())
      check(`${name}: covered background cannot take keyboard focus`, await dialog(page).evaluate(element => element.matches(':modal') && element.contains(document.activeElement)))
    }
    const save = button(dialog(page), '收好')
    check(`${name}: keyboard reaches the fully visible save action`, await tabTo(page, save) && await inViewAndHit(save))
    await page.keyboard.press('Enter')
    await dialog(page).waitFor({ state: 'detached' })
    check(`${name}: keyboard save persists the entered text`, await page.evaluate(text => JSON.parse(localStorage.getItem('whale-focus:snapshot')).thoughts.some(thought => thought.text === text), `可保存的测试想法 ${name}`))
    const ask = button(page, '给我一句鼓励')
    const toolsLauncher = button(page, '专注工具')
    await showFocusTools(page)
    check(`${name}: the paused chooser offers one encouragement action`, await button(menu, '给我一句鼓励').count() === 1 && await ask.count() === 1)
    await ask.scrollIntoViewIfNeeded()
    const before = await focusBounds(page)
    await ask.click()
    const reader = page.getByRole('region', { name: '一句鼓励' })
    const speech = page.locator('.fp-companion-speech[data-visible="true"]')
    const quote = reader.locator('.fp-reader-quote')
    const close = button(reader, '收到鼓励了')
    const next = button(reader, '换一句鼓励')
    const favorite = button(reader, '收藏这句')
    const category = reader.getByRole('combobox', { name: '鼓励类型' })
    await reader.waitFor()
    check(`${name}: one requested quote and one control set appear without a second dialog`, await reader.count() === 1 && await quote.count() === 1 && !await dialog(page).count() && await close.isVisible())
    await category.selectOption('ASKB')
    // The fixture selects the longest current interrupted line, without assuming
    // random draws exhaust the pool or rerolling until a convenient result appears.
    check(`${name}: the interrupted quote is readable in full without clipping`, await quote.innerText() === interruptedLine && await quote.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1))
    if (font < 32 && height >= 667) {
      check(`${name}: opening and changing a request preserves the timer, tool and tab targets`, sameBounds(before, await focusBounds(page)))
      check(`${name}: resume and the paused tools launcher stay reachable during reading`, await inViewAndHit(button(page, '继续专注')) && await inViewAndHit(toolsLauncher))
    }
    await page.screenshot({ path: path.join(output, `${name}-reader.png`) })
    check(`${name}: keyboard reaches the direct favorite action`, await tabTo(page, favorite) && await inViewAndHit(favorite))
    await page.keyboard.press('Enter')
    await page.waitForFunction(text => JSON.parse(localStorage.getItem('whale-focus:snapshot')).quoteFavorites.some(q => !q.deletedAt && q.text === text), interruptedLine)
    check(`${name}: the actual saved sentence is marked`, await button(reader, '取消收藏这句').getAttribute('aria-pressed') === 'true')
    check(`${name}: the native category selector is keyboard reachable`, await tabTo(page, category) && await inViewAndHit(category))
    await category.selectOption('ASKT')
    check(`${name}: selecting a category updates the sentence in the same reader`, await quote.innerText() !== interruptedLine && await category.inputValue() === 'ASKT' && !await dialog(page).count())
    check(`${name}: the reader close action is keyboard reachable`, await tabTo(page, close) && await inViewAndHit(close))
    await page.keyboard.press('Enter')
    await reader.waitFor({ state: 'detached' })
    check(`${name}: closing returns keyboard focus to the paused tools launcher`, await toolsLauncher.evaluate(element => element === document.activeElement))
    if (font < 32 && height >= 667) {
      // The longest real ASKB line above may need the plate. Exercise head
      // geometry separately with an actual short draw, at this same viewport.
      const geometryBefore = await focusBounds(page)
      await showFocusTools(page)
      await ask.click()
      await reader.waitFor()
      await headSizedReader(page, reader)
      check(`${name}: a head-sized request preserves timer, tool and tab targets`, sameBounds(geometryBefore, await focusBounds(page)))
      check(`${name}: the speech bubble sits immediately above the drawn head`, await speechAtHead(page, speech))
      const digits = await page.locator('.fp-digits').boundingBox()
      const bubble = await speech.boundingBox()
      check(`${name}: the entire bubble clears the clock`, bubble.y >= digits.y + digits.height - 1)
      const wordBox = await quote.boundingBox()
      for (const control of [next, favorite, category]) {
        const box = await control.boundingBox()
        check(`${name}: ${await control.getAttribute('aria-label') || await control.innerText()} is directly under the spoken text and clear of the face`,
          await inViewAndHit(control) && box.width >= 44 && box.height >= 44 && box.y >= wordBox.y + wordBox.height - 1 && box.y + box.height <= bubble.y + bubble.height + 1)
      }
      await close.click()
      await reader.waitFor({ state: 'detached' })
    }
    await context.close()
  }

  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(`resize: ${error.message}`))
  await page.goto(url)
  await page.getByRole('button', { name: /^调整专注时长/ }).click()
  const durationRuler = dialog(page).getByRole('slider')
  await setPickerMinutes(dialog(page), 37)
  await durationRuler.evaluate(element => { window.originalDurationRuler = element })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await page.locator('.home[data-layout="readable"]').waitFor()
  check('Enlarging text keeps the same duration ruler, value and focus in the anchored picker', await durationRuler.evaluate(element =>
    element === window.originalDurationRuler && element.getAttribute('aria-valuenow') === '37' && Math.abs(element.scrollLeft - 360) <= 1 && document.activeElement === element))
  await page.evaluate(() => { document.documentElement.style.fontSize = '16px' })
  await page.locator('.home[data-layout="scene"]').waitFor()
  check('Returning to the original text size preserves its ruler and reachable completion action', await durationRuler.evaluate(element =>
    element === window.originalDurationRuler && element.getAttribute('aria-valuenow') === '37') && await inViewAndHit(button(dialog(page), '完成时长调整')))
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  check('Escape closes the preparation ruler without applying or starting', await page.getByRole('button', { name: '调整专注时长，当前 25 分钟', exact: true }).isVisible() &&
    await page.evaluate(() => !JSON.parse(localStorage.getItem('whale-focus:snapshot'))?.timer.session))
  await showFocusTools(page)
  await button(page, '记下想法').click()
  await page.locator('#thought-text').fill('缩放和键盘变化期间保留的文字')
  await page.locator('#thought-text').evaluate(element => { window.originalEditor = element; element.setSelectionRange(2, 5) })
  check('A roomy screen shows the quiet note in the modal top layer', await dialog(page).getAttribute('aria-modal') === 'true' && await dialog(page).getAttribute('data-layout') === 'note')
  await page.setViewportSize({ width: 320, height: 568 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await page.waitForFunction(() => document.querySelector('.focus-panel')?.getAttribute('aria-modal') === 'true')
  check('Resizing the note preserves the same input, caret and focus', await page.locator('#thought-text').evaluate(element => element === window.originalEditor && document.activeElement === element && element.selectionStart === 2 && element.selectionEnd === 5))
  await page.evaluate(() => {
    window.simulatedKeyboardHeight = 280
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => window.simulatedKeyboardHeight })
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
  await page.waitForFunction(() => document.querySelector('.focus-panel')?.getBoundingClientRect().bottom <= 281)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.screenshot({ path: path.join(output, '320-200percent-simulated-keyboard.png') })
  check('Visual-viewport keyboard resize preserves input selection', await page.locator('#thought-text').evaluate(element => element === window.originalEditor && element.value === '缩放和键盘变化期间保留的文字' && element.selectionStart === 2 && element.selectionEnd === 5))
  const save = button(dialog(page), '收好')
  check('With keyboard viewport, Tab reaches a fully visible save', await tabTo(page, save) && await inViewAndHit(save))
  check('With keyboard viewport, close remains visible and unobscured', await inViewAndHit(dialog(page).locator('.focus-panel__header button')))
  await page.evaluate(() => { delete window.visualViewport.height; window.visualViewport.dispatchEvent(new Event('resize')) })
  await page.evaluate(() => { document.documentElement.style.fontSize = '16px' })
  await page.setViewportSize({ width: 375, height: 812 })
  await page.waitForFunction(() => document.querySelector('.focus-panel')?.dataset.keyboard === 'false')
  check('Returning to roomy viewport keeps the same editor text', await page.locator('#thought-text').evaluate(element => element === window.originalEditor && element.value === '缩放和键盘变化期间保留的文字'))
  const noteClose = button(dialog(page), '收起记录，保留草稿')
  check('The quiet note exposes a visible explicit close action', await inViewAndHit(noteClose))
  await noteClose.click()
  await dialog(page).waitFor({ state: 'detached' })
  check('Closing the quiet note keeps the draft and returns focus to the paused tools launcher', await button(page, '继续草稿').isVisible() &&
    await button(page, '专注工具').evaluate(element => element === document.activeElement))
  await button(page, '继续草稿').click()
  check('Reopening the draft restores its exact text without a replacement prompt', await page.locator('#thought-text').inputValue() === '缩放和键盘变化期间保留的文字' &&
    await page.locator('.thought-switch').count() === 0)
  await button(dialog(page), '收起记录，保留草稿').click()
  await dialog(page).waitFor({ state: 'detached' })
  await showFocusTools(page)
  await button(page, '给我一句鼓励').click()
  const reader = page.getByRole('region', { name: '一句鼓励' })
  await reader.waitFor()
  await headSizedReader(page, reader)
  const next = button(reader, '换一句鼓励'), phrase = await reader.locator('.fp-reader-quote').innerText()
  await next.focus()
  await page.setViewportSize({ width: 320, height: 568 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await page.locator('.fp-voice-slot .fp-encouragement').waitFor()
  check('The large-text reading area preserves the quote and keyboard action', !await dialog(page).count() &&
    await reader.locator('.fp-reader-quote').innerText() === phrase && await next.evaluate(element => element === document.activeElement))
  await page.setViewportSize({ width: 375, height: 812 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '16px' })
  await page.locator('.fp-companion-speech[data-visible="true"]').waitFor()
  check('Returning to head-anchored reading preserves the quote and keyboard action',
    await page.locator('.fp-reader-quote:visible').innerText() === phrase && await next.evaluate(element => element === document.activeElement))
  await button(reader, '收到鼓励了').click()
  await button(page, '结束专注').click()
  await button(page, '确认结束').click()
  await button(page, '开始专注').waitFor()
  // Set up the next draw in this isolated profile's saved bag, then start through the normal UI.
  await page.evaluate(() => {
    const key = 'whale-focus:snapshot', saved = JSON.parse(localStorage.getItem(key))
    saved.scenes.focus.remaining = ['F4']
    localStorage.setItem(key, JSON.stringify(saved))
  })
  await page.clock.install()
  await page.reload()
  await button(page, '开始专注').waitFor()
  // This returning profile may speak on preparation. Let its normal 30s
  // automatic-phrase cooldown elapse before testing the authored tea start.
  await page.clock.fastForward(31_000)
  await button(page, '开始专注').click()
  await page.locator('.blue-companion[data-scene="F4"]').waitFor()
  const automatic = page.locator('.fp-bubble:visible')
  await automatic.waitFor()
  check('The automatic tea-scene line points at its off-center head', await speechAtHead(page, automatic))
  await showFocusTools(page)
  const digitsBefore = await page.locator('.fp-digits').boundingBox()
  await button(page, '给我一句鼓励').click()
  const teaReader = page.getByRole('region', { name: '一句鼓励' })
  await teaReader.waitFor()
  const requested = await headSizedReader(page, teaReader)
  const digitsAfter = await page.locator('.fp-digits').boundingBox()
  check('Requesting a phrase in the tea scene keeps the tail on the same head and the clock still',
    await speechAtHead(page, requested) && Math.abs(digitsBefore.y - digitsAfter.y) <= 1 && !await automatic.count())
  await page.screenshot({ path: path.join(output, '375x812-tea-reader.png') })
  await button(teaReader, '收到鼓励了').click()
  await button(page, '继续专注').click()
  await page.setViewportSize({ width: 320, height: 568 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await button(page, '暂停专注').click()
  await button(page, '继续专注').waitFor()
  check('Pause now reports its state without adding an automatic phrase', await page.locator('.fp-bubble, .fp-node-text').count() === 0)
  // Exercise automatic full-text fallback with a real start in a fresh profile,
  // not a pause (now deliberately silent) or an event suppressed by cooldown.
  const passingContext = await browser.newContext({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })
  const passingPage = await passingContext.newPage()
  passingPage.on('pageerror', error => errors.push(`passing line: ${error.message}`))
  await passingPage.goto(url)
  await passingPage.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await button(passingPage, '开始专注').click()
  const fullLine = passingPage.locator('.fp-bubble p')
  const source = passingPage.locator('.fp-voice-slot').getByRole('button', { name: /查看全文/ })
  await source.waitFor()
  const startedLine = await fullLine.textContent()
  check('A passing line that cannot fit at 200% leaves the reading choice to the user', !await dialog(passingPage).count())
  await source.click()
  check('The plate’s full-text action opens the same complete passing line',
    startedLine.trim().length > 0 && await dialog(passingPage).locator('.fp-full-message').innerText() === startedLine)
  await passingPage.keyboard.press('Escape')
  await button(passingPage, '暂停专注').waitFor()
  await passingContext.close()
  check('No browser page errors', errors.length === 0)
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ browser: browser.version(), checks, errors, keyboard: 'simulated visualViewport; not a physical keyboard/device test' }, null, 2))
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
