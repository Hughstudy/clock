import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { webkit } from 'playwright'
import { holdFocusCard, launchChromium, showFocusTools } from './lib/browser.mjs'
import { prepareMinutes, setPickerMinutes, applyPickerMinutes } from './focus-duration-actions.mjs'
import { build, preview } from 'vite'

const output = path.resolve(process.env.IOS_REVIEW_OUTPUT || '.preview/ios-design')
const outDir = path.join(output, 'build')
const checks = [], errors = []
const check = (name, ok) => { assert.ok(ok, name); checks.push(name); console.log('PASS', name) }
const button = (p, name) => p.getByRole('button', { name, exact: true })
const stable = (a, b) => ['x', 'y', 'width', 'height'].every(k => Math.abs(a[k] - b[k]) <= 1)
const snapshot = p => p.evaluate(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')))
const watch = (p, label) => { p.on('pageerror', e => errors.push(`${label}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error') errors.push(`${label}: ${m.text()}`) }) }
process.env.BASE_PATH = '/clock/'
await mkdir(output, { recursive: true })
await build({ build: { outDir } })
const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
const url = `http://127.0.0.1:${server.httpServer.address().port}/clock/`
const browser = holdFocusCard(process.env.IOS_BROWSER === 'webkit' ? await webkit.launch() : await launchChromium())
try {
  for (const [width, height] of [[320, 568], [375, 667], [375, 812], [430, 932], [568, 320], [667, 375], [844, 390]]) for (const font of [16, 32]) {
    const name = `${width}x${height}-${font === 32 ? '200' : '100'}`
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'no-preference', timezoneId: 'Asia/Singapore' })
    const p = await ctx.newPage(); watch(p, name); p.setDefaultTimeout(8000)
    await p.clock.install({ time: new Date('2026-11-07T04:00:00+08:00') })
    await p.goto(url); await button(p, '开始专注').waitFor()
    await p.evaluate(font => { document.documentElement.style.fontSize = `${font}px` }, font)
    await p.clock.runFor(300)
    if (font === 32) await p.locator('.home[data-layout="readable"]').waitFor()
    await p.screenshot({ path: path.join(output, `${name}-ready.png`) })
    if (font === 32) {
      const pet = button(p, '摸摸蓝色伙伴')
      check(`${name}: the enlarged layout keeps the companion below the clock and reachable`, await pet.evaluate(e => {
        const clock = document.querySelector('.fp-digits').getBoundingClientRect()
        const pet = e.getBoundingClientRect(), art = e.querySelector('svg').getBoundingClientRect()
        return pet.width >= 44 && pet.height >= 44 && art.top >= clock.bottom && art.bottom <= innerHeight &&
          e.contains(document.elementFromPoint(art.x + art.width / 2, art.y + art.height * .55))
      }))
      await pet.press('Enter')
      await p.waitForFunction(() => document.querySelector('.blue-companion').dataset.touch === 'pat')
    }
    check(`${name}: no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const clock = p.getByRole('button', { name: /^调整专注时长/ })
    const clockBefore = await clock.boundingBox()
    const scroll = () => p.evaluate(() => [scrollX, scrollY, document.querySelector('.fp-plate').scrollTop])
    const initialScroll = await scroll()
    await clock.click()
    const picker = p.getByRole('dialog')
    const apply = button(picker, '完成时长调整')
    check(`${name}: duration confirmation is visible and hit-testable`, await apply.evaluate(e => {
      const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return r.top >= 0 && r.bottom <= innerHeight && e.contains(hit)
    }))
    await setPickerMinutes(picker, 29)
    await p.keyboard.press('Escape'); await picker.waitFor({ state: 'hidden' })
    check(`${name}: dismissing the picker preserves the original preparation`, await clock.innerText() === '25:00' && !(await snapshot(p))?.timer.session)
    await clock.click()
    await setPickerMinutes(picker, 31)
    await applyPickerMinutes(picker)
    check(`${name}: applying a new time returns to the stationary clock in preparation`, await clock.innerText() === '31:00' &&
      stable(clockBefore, await clock.boundingBox()) && JSON.stringify(initialScroll) === JSON.stringify(await scroll()) &&
      await clock.evaluate(e => e === document.activeElement) && !(await snapshot(p))?.timer.session)
    const primary = button(p, '开始专注')
    await primary.scrollIntoViewIfNeeded()
    const up = await primary.boundingBox()
    await p.mouse.move(up.x + up.width / 2, up.y + up.height / 2); await p.mouse.down(); await p.clock.runFor(180)
    const down = await primary.boundingBox()
    check(`${name}: pressed primary retains its complete 44px target`, stable(up, down) && down.width >= 44 && down.height >= 44)
    await p.mouse.up(); await button(p, '暂停专注').waitFor()
    const tools = await showFocusTools(p)
    const mark = button(tools, '留个标记'); await mark.scrollIntoViewIfNeeded()
    const before = await mark.boundingBox()
    const point = { x: before.x + before.width - 4, y: before.y + before.height / 2 }
    await p.mouse.click(point.x, point.y); await p.waitForFunction(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')).thoughts.length === 1)
    await p.clock.runFor(900)
    check(`${name}: saving a marker dismisses the choices and keeps the timer paused`,
      !await tools.isVisible() && (await snapshot(p)).timer.session.status === 'paused')
    await showFocusTools(p)
    await mark.click()
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')).thoughts.length === 2)
    check(`${name}: deliberately reopening the tools saves a second marker`, !await tools.isVisible() && !await p.locator('#thought-text').count())
    if (font === 32) {
      check(`${name}: enlarged clock has its own clear region`, await p.evaluate(() => {
        const t = document.querySelector('.fp-digits').getBoundingClientRect(), c = document.querySelector('.fp-plate').getBoundingClientRect()
        return (t.bottom <= c.top || t.right <= c.left) && c.height > 40 && document.querySelector('.home').dataset.layout === 'readable'
      }))
      await p.locator('.fp-plate').evaluate(e => { e.scrollTop = 0 })
    }
    await p.screenshot({ path: path.join(output, `${name}-marked.png`) })
    await button(p, '专注工具').press('Enter')
    check(`${name}: keyboard opening focuses the first tool`, await button(tools, '记下想法').evaluate(e => e === document.activeElement))
    for (const next of ['给我一句鼓励', '留个标记']) {
      // macOS WebKit's default Tab mode skips buttons; Option-Tab includes all controls.
      await p.keyboard.press(process.env.IOS_BROWSER === 'webkit' ? 'Alt+Tab' : 'Tab')
      check(`${name}: keyboard follows the control order to ${next}`, await button(p, next).evaluate(e => e === document.activeElement))
    }
    await button(p, '记下想法').click(); await p.locator('#thought-text').fill(`想法 ${name}`)
    const dialog = p.getByRole('dialog'); const close = button(dialog, '收起记录，保留草稿')
    check(`${name}: editor has a reachable close action`, await close.evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 }))
    await p.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' })
    await p.locator('.fp-plate').evaluate(e => { e.scrollTop = 0 })
    check(`${name}: closing the editor returns to the paused timer`, await button(p, '继续专注').isVisible())
    await ctx.close()
  }
  // Chromium can emulate hardware safe-area values. Exercise the PWA viewport
  // intersection separately from WebKit's zero-inset desktop viewport.
  if (browser.browserType().name() === 'chromium') {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
    watch(page, 'phone safe area')
    const cdp = await page.context().newCDPSession(page)
    const top = 59, bottom = 34
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left: 0, right: 0 } })
    await page.goto(url)
    await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
    await page.locator('.home[data-layout="readable"]').waitFor()
    await page.getByRole('button', { name: /^调整专注时长/ }).tap()
    const dialog = page.getByRole('dialog'), confirm = button(dialog, '完成时长调整')
    const fits = async (top, bottom) => {
      const box = await dialog.boundingBox(), close = await confirm.boundingBox()
      return box.y >= top && box.y + box.height <= bottom && close.y >= top && close.y + close.height <= bottom
    }
    check('Portrait duration picker clears the status area and home indicator', await fits(top, 844 - bottom))
    await page.screenshot({ path: path.join(output, '390x844-200-safe-duration.png') })
    await setPickerMinutes(dialog, 37)
    await page.evaluate(() => {
      Object.defineProperties(visualViewport, { height: { configurable: true, value: 300 }, offsetTop: { configurable: true, value: 80 } })
      visualViewport.dispatchEvent(new Event('resize'))
    })
    check('A panned visual viewport keeps confirmation visible and the chosen value intact', await fits(80, 380) && await dialog.getByRole('slider').getAttribute('aria-valuenow') === '37')
    await confirm.tap()
    check('Applying from the reduced visual viewport prepares the selected duration', await page.getByRole('button', { name: '调整专注时长，当前 37 分钟' }).isVisible())
    await page.evaluate(() => { delete visualViewport.offsetTop; delete visualViewport.height })
    await page.setViewportSize({ width: 844, height: 390 })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 21, left: 59, right: 59 } })
    await page.getByRole('button', { name: /^调整专注时长/ }).tap()
    const rotated = await dialog.boundingBox()
    check('Landscape picker clears both horizontal safe insets and the home indicator',
      rotated.x >= 59 && rotated.x + rotated.width <= 844 - 59 && await fits(0, 390 - 21))
    await page.keyboard.press('Escape')
    await page.context().close()
  }
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  const p = await ctx.newPage(); watch(p, 'connected journeys')
  await p.clock.install({ time: new Date('2026-11-07T04:00:00+08:00') }); await p.goto(url)
  await button(p, '开始专注').waitFor(); await p.evaluate(() => navigator.serviceWorker.ready)
  check('New installation remains quiet on Focus', await p.locator('.fp-note').isHidden())
  await button(p, '设置').click()
  const status = p.locator('details').filter({ has: p.locator('summary', { hasText: '应用状态' }) })
  await status.locator('summary').click()
  check('Settings keeps offline readiness available', (await status.innerText()).includes('已准备好离线使用'))
  await p.screenshot({ path: path.join(output, 'settings.png') }); await button(p, '回到专注').click()
  await prepareMinutes(p, 1)
  await button(p, '开始专注').click(); await button(p, '暂停专注').waitFor(); await p.clock.fastForward(60100)
  await button(p, '开始专注').waitFor(); const finished = (await snapshot(p)).records[0].sessionId
  await p.reload(); await button(p, '开始专注').waitFor()
  check('A recent automatic suggestion retains its actual result after reload', (await snapshot(p)).restSuggestionSessionId === finished)
  await button(p, '潮汐呼吸').click(); await button(p, '结束引导').click()
  await button(p, '开始专注').waitFor()
  // Older clients could leave a short break prepared without starting it.
  await p.evaluate(() => {
    const key = 'whale-focus:snapshot'
    const state = JSON.parse(localStorage.getItem(key))
    state.timer.phase = 'shortBreak'
    state.lastRestEnd = null
    state.revision++
    localStorage.setItem(key, JSON.stringify(state))
  })
  for (const elapsed of [0, 3601000]) {
    if (elapsed) await p.clock.fastForward(elapsed)
    await p.reload(); await button(p, '开始专注').waitFor()
    const state = await snapshot(p)
    check(`A legacy rest selection opens idle focus without resurrecting an old result ${elapsed ? 'after' : 'before'} the suggestion cutoff`,
      !state.timer.session && !state.restSuggestionSessionId && state.records.length === 1 && state.restMemories.length === 1 &&
      await p.locator('.fp-clock-phase').innerText() === '准备专注' && await button(p, '潮汐呼吸').isVisible() &&
      !await button(p, '开始休息').count() && !await p.locator('.fp-result').count() && !await button(p, '好呀').count())
  }
  // The sky follows the device clock, so the garden is at its darkest here.
  await p.clock.setSystemTime(new Date(2026, 10, 8, 20, 0, 0))
  let reviewedNight = false
  for (let i = 0; i < 9; i++) {
    await button(p, '开始专注').click(); await button(p, '暂停专注').waitFor()
    if (await p.locator('.home').getAttribute('data-setting') === 'garden') {
      await button(p, '暂停专注').click(); await button(p, '继续专注').waitFor()
      const colors = await p.evaluate(() => [getComputedStyle(document.querySelector('.fp-digits')).color, getComputedStyle(document.querySelector('.fp-scene')).backgroundColor])
      const luminance = rgb => rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0)
      const values = colors.map(luminance).sort((a, b) => b - a)
      check('Night countdown meets at least 4.5:1 contrast on the darkest sky', (values[0] + .05) / (values[1] + .05) >= 4.5)
      await p.screenshot({ path: path.join(output, 'night-paused.png') }); reviewedNight = true; break
    }
    await button(p, '结束专注').click(); await button(p, '确认结束').click(); await button(p, '开始专注').waitFor()
  }
  check('The night scene was reached and reviewed', reviewedNight)
  await button(p, '记录').click(); await p.screenshot({ path: path.join(output, 'records.png') })
  check('No browser or console errors', errors.length === 0)
  await ctx.close()
} finally {
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ browser: browser.version(), checks, errors }, null, 2))
  await browser.close(); await new Promise(resolve => server.httpServer.close(resolve))
}
