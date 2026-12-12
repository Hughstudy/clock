// Drive the production clock, including recovery. The scene and the guide never issue timing commands.
export async function checkTide(browser, url, check) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true, timezoneId: 'Asia/Singapore' })
  const errors = []
  page.setDefaultTimeout(6000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')))
  const button = name => page.getByRole('button', { name, exact: true })
  const live = page.locator('p[aria-live]')
  const guide = page.locator('.tide-guide')
  const phase = guide.locator('strong')
  const tracks = () => guide.locator('svg').evaluate(svg => svg.getAnimations({ subtree: true }).length)
  try {
    await page.clock.install({ time: new Date('2026-12-12T12:00:00+08:00') })
    await page.goto(url)
    await button('开始专注').tap()
    await button('结束专注').tap()
    await button('确认结束').tap()
    await button('先不用').waitFor()
    await live.filter({ hasText: '要一起调息一分钟吗？' }).waitFor()
    await button('先不用').press('Escape')
    check('Escape dismisses the invitation, restores keyboard focus and keeps the timer idle',
      !await button('好呀').count() && await button('开始专注').evaluate(el => el === document.activeElement) && !(await saved()).timer.session)
    await page.reload()
    await button('潮汐呼吸').waitFor()
    check('Reloading a receipt never replays a breathing invitation', !await button('好呀').count())
    check('The guide exposes its duration to assistive technology', await page.getByRole('button',
      { name: '潮汐呼吸', description: '1 分钟', exact: true }).isVisible())
    await button('潮汐呼吸').tap()
    await button('暂停引导').waitFor()
    const start = await saved()
    const id = start.timer.session.id
    await live.filter({ hasText: '吸气' }).waitFor()
    check('An active guide has a single live region and moving water', await live.count() === 1 &&
      await phase.innerText() === '吸气' && await tracks() > 0 && (await page.title()).includes('潮汐呼吸'))
    await page.clock.fastForward(4400)
    await live.filter({ hasText: '呼气' }).waitFor()
    check('The first exhale keeps the controls visible past the focus tuck delay',
      await phase.innerText() === '呼气' && await button('暂停引导').isVisible() && !await page.locator('.fp-handle:visible').count())
    await button('暂停引导').tap()
    await button('继续引导').waitFor()
    const paused = (await saved()).timer.session
    await page.clock.fastForward(90_000)
    await page.reload()
    await button('继续引导').waitFor()
    const restored = (await saved()).timer.session
    check('Pause and reload preserve the exact guide and remaining time', restored.status === 'paused' &&
      restored.id === id && restored.remainingMs === paused.remainingMs && restored.remainingMs > 0 &&
      await phase.innerText() === '已暂停')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('.app[data-reduced-motion="true"]').waitFor()
    await button('继续引导').tap()
    await button('暂停引导').waitFor()
    check('Reduced motion keeps the resumed phase but stops all wave tracks', await phase.innerText() === '呼气' && !await tracks())
    const deadline = (await saved()).timer.session.deadline
    const seek = async elapsed => page.clock.fastForward(deadline - 60_000 + elapsed - await page.evaluate(() => Date.now()))
    for (let i = 1; i < 6; i++) {
      await seek(i * 10_000 + 500)
      await live.filter({ hasText: '吸气' }).waitFor()
      const inhale = await phase.innerText()
      await seek(i * 10_000 + 4500)
      await live.filter({ hasText: '呼气' }).waitFor()
      check(`Breath ${i + 1} follows the original schedule without animation or a second timer`,
        inhale === '吸气' && await phase.innerText() === '呼气' && (await saved()).timer.session.id === id)
    }
    await seek(125_000)
    await button('开始专注').waitFor()
    await page.reload()
    await button('开始专注').waitFor()
    const final = await saved()
    const [memory] = final.restMemories
    check('A late return completes exactly one 60-second rest with no extra focus or unattended chain',
      !final.timer.session && final.restMemories.length === 1 && memory.sessionId === id && memory.elapsedMs === 60_000 &&
      memory.endReason === 'deadline' && final.records.length === start.records.length &&
      final.participations.length === start.participations.length && !await guide.count() && !await button('好呀').count())
    check('Breathing has no console or runtime errors', !errors.length)
  } finally {
    await page.close()
  }
}
