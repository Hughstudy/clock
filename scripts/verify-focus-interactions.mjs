import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { holdFocusCard, launchChromium, showFocusTools } from './lib/browser.mjs'
import { build, preview } from 'vite'
import { focusTime, prepareMinutes } from './focus-duration-actions.mjs'
import { checkDurationRuler } from './check-duration-ruler.mjs'
import { checkRemainingTime } from './check-remaining-time.mjs'
import { checkTimerNotices } from './check-timer-notices.mjs'

const output = path.resolve(process.env.FOCUS_REVIEW_OUTPUT || '.preview/v35-interactions')
const outDir = path.join(output, 'build')
const key = 'whale-focus:snapshot'
const checks = []
const errors = []
const check = (name, condition) => { assert.ok(condition, name); checks.push(name); console.log('PASS', name) }
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const tap = (page, name) => button(page, name).click()
const toolbox = page => page.getByRole('dialog', { name: '专注工具', exact: true })
async function useTool(page, name) {
  await showFocusTools(page)
  await tap(page, name)
}
const noTools = async page => !(await button(page, '专注工具').count()) && !(await toolbox(page).count()) &&
  !(await button(page, '给我一句鼓励').count()) && !(await button(page, '留个标记').count()) && !(await button(page, '记下想法').count())
const snapshot = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key)
const dialog = page => page.getByRole('dialog')
const bookEditor = page => page.locator('[data-jl-detail="editor"]')
const geometry = page => page.evaluate(() => ({
  height: document.scrollingElement.scrollHeight,
  bounds: ['.fp-primary .btn-primary', '.tab-bar'].flatMap(selector => {
    const rect = document.querySelector(selector).getBoundingClientRect()
    return [rect.x, rect.y, rect.width, rect.height]
  }),
}))
function stable(before, after) {
  return before.height === after.height && before.bounds.every((value, i) => Math.abs(value - after.bounds[i]) <= 1)
}
async function failWrites(page, fail) {
  await page.evaluate(({ key, fail }) => {
    if (!fail) { Storage.prototype.setItem = window.originalSetItem; return }
    window.originalSetItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Injected quota failure', 'QuotaExceededError')
      return window.originalSetItem.call(this, name, value)
    }
  }, { key, fail })
}
async function end(page) {
  await tap(page, '结束专注')
  await tap(dialog(page), '确认结束')
}
process.env.BASE_PATH = '/clock/'
await mkdir(output, { recursive: true })
// Include the design comparison only in this isolated test build.
await build({ build: { outDir, rolldownOptions: { input: [path.resolve('index.html'), path.resolve('preview/focus/index.html')] } } })
const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await launchChromium()
  const url = `http://127.0.0.1:${server.httpServer.address().port}/clock/`
  await checkRemainingTime(browser, url, check, output)
  holdFocusCard(browser)
  const context = await browser.newContext({ viewport: { width: 375, height: 850 }, timezoneId: 'Asia/Singapore', reducedMotion: 'reduce' })
  context.on('page', page => {
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  await page.clock.install({ time: new Date('2026-10-31T23:58:00+08:00') })
  await page.goto(url)
  await button(page, '开始专注').waitFor()
  await page.evaluate(() => navigator.serviceWorker.ready)
  check('A new install opens quietly: no status note on Focus once offline use is ready', await button(page, '查看状态').count() === 0 &&
    await page.locator('.fp-note').isHidden())
  await page.screenshot({ path: path.join(output, 'console-375.png') })
  check('Focus preparation has one time readout and no duration preset row',
    await focusTime(page).count() === 1 && await page.getByRole('group', { name: '专注时长' }).count() === 0 &&
    await page.getByRole('button', { name: /^(5 分钟|15 分钟|25 分钟|其他)$/ }).count() === 0)
  check('Preparation has no new-tool entry', await noTools(page))
  await prepareMinutes(page, 15)
  check('Choosing a duration changes only the ready display',
    !(await snapshot(page))?.timer.session && await page.locator('.fp-digits').innerText() === '15:00')
  await focusTime(page).click()
  const preparationRuler = dialog(page).getByRole('slider', { name: '专注时长刻度尺' })
  await preparationRuler.press('Home')
  await preparationRuler.press('ArrowLeft')
  check('The preparation ruler holds at its minimum and never starts a session',
    !(await snapshot(page))?.timer.session && await preparationRuler.getAttribute('aria-valuenow') === '1' &&
    await button(dialog(page), '完成时长调整').isEnabled())
  await page.keyboard.press('Escape')
  check('Escape returns focus to the chooser and keeps the displayed choice',
    await focusTime(page).evaluate(el => el === document.activeElement) && await page.locator('.fp-digits').innerText() === '15:00')
  await prepareMinutes(page, 5)
  await tap(page, '开始专注')
  await button(page, '暂停专注').waitFor()
  const first = await snapshot(page)
  const owner = first.timer.session.id
  check('A five-minute start preserves the configured duration and quiet default',
    first.timer.session.durationMs === 300000 && first.settings.durationsMinutes.focus === 25 && !first.settings.soundEnabled)
  check('Running has no new-tool entry', await noTools(page))
  await tap(page, '摸摸蓝色伙伴')
  check('A pat leaves panels closed', !await dialog(page).count())
  // Hold the pause transaction before it can apply. A press alone cannot
  // expose tools for an active countdown or change the saved session.
  await page.evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks)
    navigator.locks.request = async (...args) => {
      navigator.locks.request = request
      await new Promise(resolve => { window.allowPause = resolve })
      return request(...args)
    }
  })
  await button(page, '暂停专注').focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => typeof window.allowPause === 'function')
  check('Pending pause leaves tools closed and the saved countdown running', await noTools(page) &&
    (await snapshot(page)).timer.session.status === 'running')
  await page.evaluate(() => window.allowPause())
  await button(page, '继续专注').waitFor()
  await toolbox(page).waitFor()
  for (const name of ['给我一句鼓励', '留个标记', '记下想法']) assert(await button(toolbox(page), name).isVisible())
  check('Keyboard focus enters the paused choices', await button(toolbox(page), '记下想法').evaluate(el => el === document.activeElement))
  const pause = (await snapshot(page)).timer.session
  await page.clock.fastForward(15_000)
  check('The keyboard pause exposes all three actions and excludes time spent choosing', pause.id === owner &&
    pause.status === 'paused' && (await snapshot(page)).timer.session.remainingMs === pause.remainingMs)
  await button(page, '继续专注').click()
  await button(page, '暂停专注').waitFor()
  check('Resume works directly with the chooser open and keeps the original session',
    await noTools(page) && (await snapshot(page)).timer.session.id === owner)
  await showFocusTools(page)
  const baseline = await geometry(page)
  await tap(page, '留个标记')
  await button(page, '补充文字').waitFor()
  const markerA = (await snapshot(page)).thoughts[0].id
  check('Marker and undo do not move controls or increase background height', stable(baseline, await geometry(page)))
  await page.clock.fastForward(850)
  await useTool(page, '留个标记')
  await useTool(page, '记下想法')
  await tap(dialog(page), '回顾')
  await page.getByRole('tab', { name: '想法', exact: true }).click()
  await page.locator(`[data-jl-note="${markerA}"]`).click()
  await tap(page.locator('[data-jl-detail="note"]'), '补充文字')
  await page.locator('#thought-text').fill('只补第一个记号')
  await tap(bookEditor(page), '保存想法')
  await page.waitForFunction(({ key, id }) => JSON.parse(localStorage.getItem(key)).thoughts.find(t => t.id === id)?.text === '只补第一个记号', { key, id: markerA })
  const marked = (await snapshot(page)).thoughts
  check('Supplement updates the selected marker only', marked.length === 2 && marked.find(t => t.id !== markerA).text === '')
  await page.locator('[data-jl-detail="note"]').waitFor()
  await page.locator('[data-jl-back]').click()
  await tap(page.getByRole('navigation', { name: '主导航' }), '专注')
  await useTool(page, '记下想法')
  await page.locator('#thought-text').fill('晚上取快递')
  await page.clock.fastForward(800)
  const resumePeer = await context.newPage()
  await resumePeer.clock.install({ time: new Date(await page.evaluate(() => Date.now())) })
  await resumePeer.goto(url)
  await tap(resumePeer, '继续专注')
  await button(resumePeer, '暂停专注').waitFor()
  await resumePeer.close()
  await page.bringToFront()
  await page.clock.fastForward(300000)
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).records.length === 1, key)
  check('Expiry leaves the editor and text in place', await page.locator('#thought-text').inputValue() === '晚上取快递' &&
    await page.locator('#thought-text').evaluate(el => el === document.activeElement))
  const second = await context.newPage()
  await second.clock.install({ time: new Date(await page.evaluate(() => Date.now())) })
  await second.goto(url)
  // A tab opened within the hour shows the finished session's saved result, then prepares focus.
  await second.getByText('专注结束', { exact: true }).waitFor()
  await tap(second, '准备专注')
  await tap(second, '开始专注')
  await page.waitForFunction(({ key, owner }) => {
    const active = JSON.parse(localStorage.getItem(key)).timer.session
    return active && active.id !== owner
  }, { key, owner })
  await tap(dialog(page), '收好')
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).thoughts.some(t => t.text === '晚上取快递'), key)
  const drafted = (await snapshot(page)).thoughts.filter(t => t.text === '晚上取快递')
  check('Draft saved after midnight and a second-tab start stays with the original session and creation day',
    drafted.length === 1 && drafted[0].sessionId === owner && drafted[0].dateKey === '2026-10-31')
  if (await dialog(page).count()) await page.keyboard.press('Escape')
  const beforeReading = await geometry(page)
  await useTool(page, '给我一句鼓励')
  const reader = page.getByRole('region', { name: '一句鼓励' })
  const reading = page.locator('.fp-reader-quote:visible')
  const phrase = await reading.innerText()
  const category = reader.getByRole('combobox', { name: '鼓励类型' })
  const toolsLauncher = button(page, '专注工具')
  const dismissReader = button(reader, '收到鼓励了')
  check('Opening a requested quote leaves the timer and navigation in place', stable(beforeReading, await geometry(page)))
  const whileReading = await snapshot(page)
  await useTool(page, '留个标记')
  await page.waitForFunction(({ key, count }) => JSON.parse(localStorage.getItem(key)).thoughts.length === count + 1,
    { key, count: whileReading.thoughts.length })
  const markedWhileReading = await snapshot(page)
  check('Marking while reading keeps the quote and the same paused session',
    await reading.innerText() === phrase && markedWhileReading.timer.session.id === whileReading.timer.session.id &&
    markedWhileReading.timer.session.status === 'paused' && markedWhileReading.thoughts.at(-1).sessionId === whileReading.timer.session.id)
  check('Encouragement opens directly in the daily category', await category.inputValue() === 'ASKG')
  await category.selectOption('ASKG')
  check('Selecting the current category keeps the original quote', await reading.innerText() === phrase)
  await category.selectOption('ASKB')
  const interrupted = await reading.innerText()
  check('Changing the category presents a different quote in the same reader', interrupted !== phrase && await category.inputValue() === 'ASKB' && await reader.count() === 1)
  for (const [opener, task] of [['记下想法', '记下想法'], ['结束专注', '结束本次专注？']]) {
    const launch = button(page, opener)
    if (opener === '记下想法') await showFocusTools(page)
    await launch.click()
    await page.getByRole('dialog', { name: task, exact: true }).waitFor()
    check(`${opener} temporarily takes the reading surface`, !await reader.count())
    await page.keyboard.press('Escape')
    await reader.waitFor()
    check(`Back from ${opener} restores the phrase, category and original control`, await reading.innerText() === interrupted &&
      await category.inputValue() === 'ASKB' && await (opener === '记下想法' ? toolsLauncher : launch).evaluate(el => el === document.activeElement))
  }
  await page.goBack()
  await reader.waitFor({ state: 'detached' })
  check('Browser Back closes reading and restores a visible control', await toolsLauncher.evaluate(el => el === document.activeElement))
  await useTool(page, '给我一句鼓励')
  check('A new request begins in the daily category', await category.inputValue() === 'ASKG')
  await button(reader, '换一句鼓励').focus()
  await page.keyboard.press('Escape')
  await reader.waitFor({ state: 'detached' })
  check('Escape dismisses the speech and restores the paused tools launcher', await toolsLauncher.evaluate(el => el === document.activeElement))
  await second.close()
  await page.bringToFront()
  const failingSession = (await snapshot(page)).timer.session.id
  await failWrites(page, true)
  const beforeFail = await geometry(page)
  await end(page)
  await tap(page, '查看状态')
  await button(dialog(page), '重试保存').waitFor()
  check('Failed save leaves its retry reachable and controls stable', stable(beforeFail, await geometry(page)))
  // The status sheet is modal: close it, carry on, and find the same retry there afterwards.
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await tap(page, '计时休息')
  await button(page, '暂停休息').waitFor()
  await failWrites(page, false)
  await tap(page, '查看状态')
  await tap(dialog(page), '重试保存')
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).timer.phase === 'shortBreak', key)
  const healed = await snapshot(page)
  check('Retry during rest persists the original focus end once', healed.records.filter(r => r.sessionId === failingSession).length === 1 && healed.timer.session?.status === 'running')
  if (await dialog(page).count()) await page.keyboard.press('Escape')
  await tap(page, '结束休息')
  await button(page, '开始专注').waitFor()
  check('Ending a rest lands directly on a one-tap focus start', !(await snapshot(page)).timer.session && await button(page, '开始专注').isEnabled())
  await tap(page, '开始专注')
  await button(page, '暂停专注').waitFor()
  const held = (await snapshot(page)).timer.session
  const pauseBox = await button(page, '暂停专注').boundingBox()
  await page.mouse.move(pauseBox.x + pauseBox.width / 2, pauseBox.y + pauseBox.height / 2)
  await page.mouse.down()
  await page.clock.fastForward(held.durationMs + 100)
  await button(page, '计时休息').waitFor()
  await page.mouse.up()
  const released = await snapshot(page)
  check('Releasing a held Pause after expiry cannot start the suggested rest',
    !released.timer.session && released.records.filter(r => r.sessionId === held.id).length === 1)
  await tap(page, '准备专注')
  await button(page, '开始专注').waitFor()
  check('Preparing the next focus does not start it', !(await snapshot(page)).timer.session)
  await tap(page, '开始专注')
  await button(page, '暂停专注').waitFor()
  const confirming = (await snapshot(page)).timer.session
  await tap(page, '结束专注')
  const asked = await page.evaluate(() => {
    const box = document.querySelector('.fp-confirm[open]').getBoundingClientRect()
    const source = [...document.querySelectorAll('.fp-control-secondary button')].find(b => b.textContent.includes('结束专注')).getBoundingClientRect()
    return { placement: document.querySelector('.fp-confirm').dataset.placement, onScreen: box.top >= 0 && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, above: box.bottom <= source.top }
  })
  check('The end confirmation rises from its own button, whole on screen, or sits in the middle when there is no room',
    asked.onScreen && (asked.placement === 'anchor' ? asked.above : asked.placement === 'center'))
  await page.clock.fastForward(confirming.durationMs + 100)
  await dialog(page).getByText('本次专注已结束。可以返回查看实际计时和保存状态。', { exact: true }).waitFor()
  const expired = await snapshot(page)
  check('An obsolete confirmation stays with a return action and settles once at expiry',
    expired.records.filter(r => r.sessionId === confirming.id && r.endReason === 'deadline').length === 1 && !await button(dialog(page), '确认结束').count())
  await tap(dialog(page), '返回计时')
  check('Results expose no new thought, marker or encouragement entry', await noTools(page))
  await tap(page, '准备专注')
  await button(page, '开始专注').waitFor()
  await useTool(page, '记下想法')
  const editor = page.locator('#thought-text')
  await editor.fill('😀'.repeat(501))
  check('Overlong text remains editable with submission disabled', await editor.inputValue() === '😀'.repeat(501) && await button(dialog(page), '收好').isDisabled())
  await editor.fill('😀'.repeat(500))
  check('A 500-code-point supplementary-character draft can be saved', await button(dialog(page), '收好').isEnabled())
  await editor.fill('   ')
  await page.keyboard.press('Escape')
  const countBeforeConflict = (await snapshot(page)).thoughts.length
  const peer = await context.newPage()
  await peer.clock.install({ time: new Date(await page.evaluate(() => Date.now())) })
  await peer.goto(url)
  const editMarker = async p => {
    await tap(p, '记录')
    await p.getByRole('tab', { name: '想法', exact: true }).click()
    await p.locator(`[data-jl-note="${markerA}"]`).click()
    await tap(p.locator('[data-jl-detail="note"]'), '编辑文字')
  }
  await editMarker(page)
  await editMarker(peer)
  await peer.locator('#thought-text').fill('另一窗口的新版本')
  await tap(bookEditor(peer), '保存想法')
  await peer.waitForFunction(({ key, id }) => JSON.parse(localStorage.getItem(key)).thoughts.find(t => t.id === id)?.text === '另一窗口的新版本', { key, id: markerA })
  await editor.fill('本页保留的另一种写法')
  await button(bookEditor(page), '另存为新想法').waitFor()
  check('Stale editing preserves both texts and requires an explicit decision',
    await editor.inputValue() === '本页保留的另一种写法' && await button(bookEditor(page), '保存想法').isDisabled())
  await tap(bookEditor(page), '另存为新想法')
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).thoughts.some(t => t.text === '本页保留的另一种写法'), key)
  const afterConflict = (await snapshot(page)).thoughts
  check('Save as new preserves the peer revision and creates exactly one additional note',
    afterConflict.length === countBeforeConflict + 1 && afterConflict.find(t => t.id === markerA).text === '另一窗口的新版本')
  await page.locator('[data-jl-detail="note"]').waitFor()
  await page.locator('[data-jl-back]').click()
  await bookEditor(page).waitFor({ state: 'detached' })
  await tap(page.getByRole('navigation', { name: '主导航' }), '专注')
  await useTool(page, '记下想法')
  await editor.fill('回执 A')
  // Closing the note keeps the draft, and Records offers to continue it.
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await tap(page, '记录')
  await page.locator('.app[data-screen="stats"]').waitFor()
  await page.getByRole('tab', { name: '想法', exact: true }).click()
  await tap(page, '继续草稿')
  check('A draft left on Focus continues on Records with its text', await editor.inputValue() === '回执 A' && await bookEditor(page).isVisible() && await dialog(page).count() === 0)
  await page.waitForFunction(() => history.state?.clockFocusTask === true)
  await page.goBack()
  await bookEditor(page).waitFor({ state: 'detached' })
  check('Browser Back closes the transferred editor without leaving Records', await page.locator('.app').getAttribute('data-screen') === 'stats')
  await tap(page.getByRole('navigation', { name: '主导航' }), '专注')
  await tap(page, '继续草稿')
  check('Transferred editor keeps its recoverable draft', await editor.inputValue() === '回执 A')
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'detached' })
  await useTool(page, '给我一句鼓励')
  check('Leaving writing for reading keeps one task open and protects the draft', await reader.count() === 1 && !await editor.count())
  await dismissReader.click()
  await tap(page, '继续草稿')
  check('Continuing restores the input after a reader visit', await editor.inputValue() === '回执 A')
  await page.evaluate(() => {
    const locks = navigator.locks
    const request = locks.request.bind(locks)
    locks.request = async (...args) => {
      locks.request = request
      await new Promise(resolve => { window.releaseWrite = resolve })
      return request(...args)
    }
  })
  await tap(dialog(page), '收好')
  await page.waitForFunction(() => typeof window.releaseWrite === 'function')
  await editor.fill('回执 B')
  await page.evaluate(() => window.releaseWrite())
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).thoughtDraft?.text === '回执 B', key)
  check('Delayed confirmation for A leaves the newer text B in the editor', await editor.inputValue() === '回执 B')
  await failWrites(page, true)
  await tap(dialog(page), '收好')
  await button(dialog(page), '重试保存').waitFor()
  await editor.fill('后续草稿 C')
  await failWrites(page, false)
  await tap(dialog(page), '重试保存')
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).thoughtDraft?.text === '后续草稿 C', key)
  const retried = await snapshot(page)
  check('Retry updates the original thought to B once and retains draft C', retried.thoughts.filter(t => t.text === '回执 B').length === 1 && !retried.thoughts.some(t => t.text === '回执 A') &&
    await editor.inputValue() === '后续草稿 C')
  await checkDurationRuler(browser, url, check)
  await checkTimerNotices(browser, url, check)
  check('No runtime or console errors', errors.length === 0)
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ browser: browser.version(), checks, errors }, null, 2))
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
