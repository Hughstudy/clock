import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build, preview } from 'vite'
import { launchChromium } from './lib/browser.mjs'

const output = path.resolve('.preview/companion-language')
const outDir = path.join(output, 'build')
const catalog = JSON.parse(await readFile('src/data/encouragement.zh-CN.json', 'utf8'))
const checks = [], errors = []
const check = (name, condition) => { assert.ok(condition, name); checks.push(name); console.log(`PASS ${name}`) }
const button = (page, name) => page.getByRole('button', { name, exact: true })
const snapshot = page => page.evaluate(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')))
const speech = page => page.locator('.fp-head-speech p')
const belongs = (pool, text) => catalog.entries.some(e => e.pool === pool && e.text === text)
const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
async function wake(page) {
  if (await page.locator('.fp-handle').count()) {
    await page.locator('.fp-handle').click()
    await page.clock.fastForward(500)
  }
}
async function endFocus(page) {
  await wake(page)
  await button(page, '结束专注').click()
  await button(page, '确认结束').click()
  await button(page, '开始专注').waitFor()
}
async function declineBreathing(page) {
  await page.getByRole('group', { name: '要一起调息一分钟吗？', exact: true }).waitFor()
  await button(page, '好呀').waitFor()
  await button(page, '先不用').click()
  await button(page, '先不用').waitFor({ state: 'hidden' })
}
async function startBreathing(page) {
  await button(page, '潮汐呼吸').click()
  await button(page, '暂停引导').waitFor()
  await page.locator('.tide-guide').filter({ hasText: /吸气|呼气/ }).waitFor()
}

// Give the existing ID adapter a reproducible prefix so opening the reader and,
// when needed, choosing its category reaches the longest real requested text.
// No catalog or application behavior is replaced.
const requested = catalog.entries.filter(e => e.pool.startsWith('ASK') && e.states.includes('focus-paused') &&
  e.requiredFacts.every(f => ['operationSaved', 'explicitRequest', ...(e.pool === 'ASKG' ? [] : ['categorySelected'])].includes(f)) && !e.when)
const longestRequested = requested.reduce((longest, entry) => entry.text.length > longest.text.length ? entry : longest)
const longestPool = requested.filter(e => e.pool === longestRequested.pool)
const longestIndex = longestPool.indexOf(longestRequested)
const targetDraw = seed => {
  let state = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  if (longestRequested.pool !== 'ASKG') state = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return Math.floor(state / 0x1_0000_0000 * longestPool.length)
}
let longTextSeed = 0
while (targetDraw(longTextSeed) !== longestIndex) longTextSeed++

process.env.BASE_PATH = '/clock/'
await mkdir(output, { recursive: true })
await build({ build: { outDir } })
const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
const browser = await launchChromium()
const url = `http://127.0.0.1:${server.httpServer.address().port}/clock/`
try {
  for (const width of [320, 375, 430]) {
    const context = await browser.newContext({ viewport: { width, height: 812 }, reducedMotion: 'reduce', hasTouch: true })
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()) })
    await page.clock.install({ time: new Date('2026-11-22T09:00:00Z') })
    await page.goto(url)
    await button(page, '开始专注').waitFor()
    check(`${width}: first use stays quiet`, await speech(page).count() === 0)
    await button(page, '开始专注').click()
    await speech(page).waitFor({ state: 'attached' })
    const started = await speech(page).innerText()
    check(`${width}: start uses its eligible pool`, belongs('STA', started))
    await page.clock.fastForward(1000)
    check(`${width}: countdown does not change the phrase`, await speech(page).innerText() === started)
    await page.clock.fastForward(5000)
    await page.locator('.home[data-chrome="away"]').waitFor()
    check(`${width}: the passing line leaves with the controls`, await speech(page).count() === 0)
    await wake(page)
    check(`${width}: waking controls does not replay speech`, await speech(page).count() === 0)

    check(`${width}: running keeps requested encouragement out of the room`, await button(page, '给我一句鼓励').count() === 0)
    await button(page, '暂停专注').click()
    await button(page, '给我一句鼓励').click()
    const reader = page.getByRole('region', { name: '一句鼓励' })
    const quote = page.locator('.fp-reader-quote:visible')
    const category = reader.getByRole('combobox', { name: '鼓励类型' })
    for (const pool of width === 375 ? ['ASKG', 'ASKS', 'ASKB', 'ASKT'] : ['ASKG']) {
      await category.selectOption(pool)
      let previous = null
      for (let i = 0; i < 24; i++) {
        const text = await quote.innerText()
        check(`${width}: ${pool} draw ${i + 1} is eligible and differs from the previous phrase`, belongs(pool, text) && text !== previous)
        previous = text
        if (i !== 23) {
          await button(reader, '换一句鼓励').focus()
          await page.keyboard.press('Enter')
        }
      }
    }
    const chosen = await quote.innerText()
    await button(reader, '收藏这句').click()
    await page.waitForFunction(text => JSON.parse(localStorage.getItem('whale-focus:snapshot')).quoteFavorites.some(q => q.text === text && q.deletedAt === null), chosen)
    const session = (await snapshot(page)).timer.session.id
    await button(page, '专注工具').click()
    await button(page, '记下想法').click()
    await page.getByRole('dialog', { name: '记下想法', exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await reader.waitFor()
    check(`${width}: returning from a paused editor preserves the requested phrase`, await quote.innerText() === chosen)
    await button(page, '结束专注').click()
    await button(page, '返回计时').click()
    await reader.waitFor()
    check(`${width}: cancelling end preserves the requested phrase and original paused timer`, await quote.innerText() === chosen && (await snapshot(page)).timer.session.id === session && (await snapshot(page)).timer.session.status === 'paused')
    await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
    await frames(page)
    check(`${width}: 200% text retains the whole phrase`, await quote.innerText() === chosen && await quote.isVisible())
    check(`${width}: 200% text does not overflow horizontally`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await button(reader, '换一句鼓励').focus()
    await page.keyboard.press('Enter')
    check(`${width}: keyboard changes the quote and retains focus`, await quote.innerText() !== chosen && await button(reader, '换一句鼓励').evaluate(e => e === document.activeElement))
    await page.screenshot({ path: path.join(output, `reader-${width}-200.png`), fullPage: true })
    await page.reload()
    await button(page, '继续专注').waitFor()
    check(`${width}: reloading a paused session does not greet or request a quote`, await speech(page).count() === 0 && await reader.count() === 0)
    check(`${width}: favorites retain clicked text and version`, (await snapshot(page)).quoteFavorites.some(q => q.text === chosen && q.copyVersion === catalog.requestedCopyVersion && q.deletedAt === null))
    await button(page, '继续专注').click()
    await button(page, '暂停专注').waitFor()
    await page.clock.fastForward(31_000)
    await endFocus(page)
    await declineBreathing(page)
    await speech(page).waitFor({ state: 'attached' })
    check(`${width}: declining the breathing invitation leaves the saved END phrase and no active timer`,
      belongs('END', await speech(page).innerText()) && !(await snapshot(page)).timer.session)
    await startBreathing(page)
    check(`${width}: immediate breathing does not stack a second automatic phrase`, await speech(page).count() === 0)
    await button(page, '结束引导').click()
    await button(page, '开始专注').waitFor()
    await page.reload()
    await button(page, '开始专注').waitFor()
    await speech(page).waitFor({ state: 'attached' })
    const greeting = await speech(page).innerText()
    check(`${width}: returning to a saved ready page greets`, belongs('RET', greeting))
    await page.clock.fastForward(1000)
    check(`${width}: entry greeting survives initial recovery without rotating`, await speech(page).innerText() === greeting)
    await page.clock.fastForward(30_000)
    await startBreathing(page)
    check(`${width}: the breathing guide replaces BRK even after the shared cooldown`,
      await speech(page).count() === 0 && (await snapshot(page)).timer.session.durationMs === 60_000)
    await page.screenshot({ path: path.join(output, `rest-${width}.png`), fullPage: true })
    await button(page, '暂停引导').click()
    await button(page, '继续引导').waitFor()
    check(`${width}: pausing the guide keeps factual feedback only`, await speech(page).count() === 0)
    await context.close()
  }
  {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce', hasTouch: true })
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()) })
    await page.clock.install({ time: new Date('2026-12-02T09:00:00Z') })
    await page.goto(url)
    await button(page, '开始专注').waitFor()
    const beganAt = await page.evaluate(() => Date.now())
    const sessions = new Set()
    let previous = null
    for (let index = 0; index < 3; index++) {
      await button(page, '开始专注').click()
      await button(page, '暂停专注').waitFor()
      await speech(page).waitFor({ state: 'attached' })
      await frames(page)
      const text = await speech(page).innerText()
      const started = await snapshot(page)
      sessions.add(started.timer.session.id)
      const readable = await page.locator('.fp-head-speech[data-visible="true"]').isVisible() || await page.locator('.fp-node-text').isVisible()
      check(`Rapid start ${index + 1} speaks a reachable STA phrase for its own session without adjacent repetition`,
        belongs('STA', text) && text !== previous && readable && sessions.size === index + 1 && started.participations.length === index + 1)
      previous = text
      await page.clock.fastForward(1000)
      check(`Rapid start ${index + 1} does not rotate its phrase on countdown ticks`,
        await speech(page).innerText() === text && (await snapshot(page)).timer.session.id === started.timer.session.id)
      if (index === 1) await page.screenshot({ path: path.join(output, 'rapid-second-start-375.png') })
      await endFocus(page)
      await declineBreathing(page)
      const ended = await snapshot(page)
      check(`Rapid end ${index + 1} records once without adding another automatic line`,
        !ended.timer.session && ended.records.filter(record => record.sessionId === started.timer.session.id).length === 1 && await speech(page).count() === 0)
    }
    check('All three genuine starts occurred within the shared 30-second interval', await page.evaluate(() => Date.now()) - beganAt < 30_000)
    await page.clock.fastForward(31_000)
    check('Waiting past the cooldown does not replay a suppressed ending line', await speech(page).count() === 0 && !(await snapshot(page)).timer.session)

    await startBreathing(page)
    await button(page, '结束引导').click()
    await button(page, '开始专注').waitFor()
    await page.reload()
    await speech(page).waitFor({ state: 'attached' })
    check('A returning ready page still greets from RET', belongs('RET', await speech(page).innerText()))
    await button(page, '开始专注').click()
    await button(page, '暂停专注').waitFor()
    await speech(page).waitFor({ state: 'attached' })
    check('Starting immediately after a return greeting still speaks a start phrase', belongs('STA', await speech(page).innerText()))
    await page.screenshot({ path: path.join(output, 'greeting-then-start-375.png') })
    await endFocus(page)
    await button(page, '设置').click()
    await page.getByRole('switch', { name: '节点鼓励', exact: true }).uncheck()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')).settings.encouragementEnabled === false)
    await button(page, '回到专注').click()
    await button(page, '开始专注').click()
    await button(page, '暂停专注').waitFor()
    await page.clock.fastForward(1000)
    check('An explicit off preference still suppresses start encouragement', await speech(page).count() === 0)
    await button(page, '暂停专注').click()
    await button(page, '给我一句鼓励').click()
    await page.locator('.fp-reader-quote:visible').waitFor()
    check('Requested encouragement still works while automatic encouragement is off',
      belongs('ASKG', await page.locator('.fp-reader-quote:visible').innerText()) && (await snapshot(page)).timer.session.status === 'paused')
    await context.close()
  }
  for (const width of [320, 375, 430]) {
    const context = await browser.newContext({ viewport: { width, height: 812 }, reducedMotion: 'reduce', hasTouch: true })
    await context.addInitScript(seed => {
      let serial = 0
      Object.defineProperty(crypto, 'randomUUID', { value: () =>
        `${seed.toString(16).padStart(8, '0')}-0000-4000-8000-${(++serial).toString(16).padStart(12, '0')}` })
    }, longTextSeed)
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()) })
    await page.goto(url)
    await button(page, '开始专注').click()
    await button(page, '暂停专注').click()
    await button(page, '给我一句鼓励').waitFor()
    // Reload on the same paused session so the seeded first draw belongs to the request.
    await page.reload()
    await button(page, '专注工具').click()
    await button(page, '给我一句鼓励').click()
    const reader = page.getByRole('region', { name: '一句鼓励' })
    if (longestRequested.pool !== 'ASKG') await reader.getByRole('combobox', { name: '鼓励类型' }).selectOption(longestRequested.pool)
    const quote = page.locator('.fp-reader-quote:visible')
    await quote.waitFor()
    check(`${width}: the longest requested text is reachable through the normal reader`, await quote.innerText() === longestRequested.text)
    for (const fontSize of ['16px', '32px']) {
      await page.evaluate(size => { document.documentElement.style.fontSize = size }, fontSize)
      await frames(page)
      check(`${width}: longest requested text remains complete at ${fontSize}`, await quote.innerText() === longestRequested.text && await quote.evaluate(e =>
        e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1))
      check(`${width}: longest-text reader stays within the viewport at ${fontSize}`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    }
    await button(reader, '换一句鼓励').focus()
    await page.keyboard.press('Enter')
    check(`${width}: long-text controls remain keyboard reachable`, await quote.innerText() !== longestRequested.text && await button(reader, '换一句鼓励').evaluate(e => e === document.activeElement))
    await context.close()
  }
  check('No browser console or page errors', errors.length === 0)
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ browser: browser.version(), checks, errors, physicalDevice: false }, null, 2))
  console.log(`${checks.length} checks passed`)
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
