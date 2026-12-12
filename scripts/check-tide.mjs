// Sample the paused production animations in one browser task. Moving only
// their playheads avoids depending on the frame rate or changing timer state.
function inspectBreath(root) {
  const creature = root.querySelector('[data-scene-part="creature"]')
  const body = creature.querySelector('[data-part="body"]')
  const tuft = creature.querySelector('[data-part="tuft"]')
  const feet = creature.querySelectorAll('[data-part="feet"] path')
  const hands = creature.querySelectorAll('[data-scene-hand]')
  const anchors = [body, tuft, ...feet, ...hands]
  const belly = root.querySelector('.tide-belly')
  const sun = root.querySelector('.tide-sun')
  const foam = root.querySelector('.tide-foam')
  const eye = root.querySelector('.tide-awake')
  const lid = root.querySelector('.tide-lids')
  const tracks = root.getAnimations({ subtree: true }).filter(track => track.playState === 'paused')
  const saved = tracks.map(track => track.currentTime)
  const sample = ms => {
    for (const track of tracks) track.currentTime = ms
    return {
      pose: anchors.map(node => node.getBoundingClientRect()),
      belly: -belly.getBoundingClientRect().top,
      sun: sun.getBoundingClientRect().width,
      foam: foam.getBoundingClientRect().top,
      eye: Number(getComputedStyle(eye).opacity),
      lid: Number(getComputedStyle(lid).opacity),
    }
  }
  try {
    const frames = [0, 2000, 4000, 7000, 10_000].map(sample)
    const initial = frames[0].pose
    const steady = feet.length === 2 && hands.length === 2 && initial.every(rect => rect.width > 0 && rect.height > 0) &&
      frames.every(frame => frame.pose.every((rect, i) => ['x', 'y', 'width', 'height'].every(key =>
        Math.abs(rect[key] - initial[i][key]) < 0.001 * initial[0].height)))
    const cycle = part => {
      const [low, rising, high, falling, end] = frames.map(frame => frame[part])
      return low < rising && rising < high && high > falling && falling > end &&
        Math.abs(end - low) < (high - low) * 0.02
    }
    const expression = [0, 400, 600, 800, 30_000, 59_200, 59_400, 59_600, 59_950].map(sample)
    const eyes = expression[0].eye === 1 && expression.at(-1).eye === 1 &&
      expression.slice(3, 6).every(frame => frame.lid === 1) &&
      expression.every(frame => Math.min(frame.eye, frame.lid) < .2)
    return { steady, eyes, sun: cycle('sun'), foam: cycle('foam'), belly: cycle('belly'),
      travel: (frames[2].belly - frames[0].belly) / initial[0].height }
  } finally {
    tracks.forEach((track, index) => { track.currentTime = saved[index] })
  }
}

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
  const phase = guide.locator('.tide-cue strong')
  const scenery = page.locator('.home [data-scenery]:not(.blue-companion__outgoing *)')
  const coast = guide.locator('.tide-coast')
  const moonOpacity = () => guide.evaluate(root => {
    const moon = root.querySelector('.tide-moon')
    return moon ? Number(getComputedStyle(moon).opacity) : 0
  })
  const tracks = () => guide.evaluate(root => root.getAnimations({ subtree: true }).length)
  const progress = () => guide.evaluate(async root => {
    const tracks = root.getAnimations({ subtree: true }).filter(track => track.effect?.target instanceof SVGElement)
    await Promise.all(tracks.map(track => track.ready))
    return tracks.map(track => ({ state: track.playState, ms: track.currentTime }))
  })
  const frozen = (tracks, elapsed) => tracks.length >= 3 && tracks.every(track =>
    track.state === 'paused' && Math.abs(track.ms - elapsed) < 250)
  try {
    // It is afternoon in UTC but already night on this device.
    await page.clock.install({ time: new Date('2026-12-12T21:00:00+08:00') })
    await page.goto(url)
    await button('开始专注').waitFor()
    const night = await scenery.getAttribute('data-night')
    await button('开始专注').tap()
    await button('暂停专注').waitFor()
    check('Preparation and the running focus activity both show local night',
      night === '1' && await scenery.getAttribute('data-night') === night)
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
    check('Opening the coast preserves the same local night with a visible moon and white countdown',
      await coast.getAttribute('data-night') === night && await moonOpacity() > 0 &&
      await page.locator('.home[data-sky-ink="light"] .fp-digits').evaluate(el => getComputedStyle(el).color === 'rgb(255, 255, 255)'))
    check('An active guide has a single live region and moving water', await live.count() === 1 &&
      await phase.innerText() === '吸气' && await tracks() > 0 && (await page.title()).includes('潮汐呼吸'))
    await page.clock.fastForward(4400)
    await live.filter({ hasText: '呼气' }).waitFor()
    check('The first exhale keeps the controls visible past the focus tuck delay',
      await phase.innerText() === '呼气' && await button('暂停引导').isVisible() && !await page.locator('.fp-handle:visible').count())
    await button('暂停引导').tap()
    await button('继续引导').waitFor()
    const paused = (await saved()).timer.session
    const elapsed = 60_000 - paused.remainingMs
    const tools = page.getByRole('dialog', { name: '专注工具', exact: true })
    await tools.waitFor()
    const stopped = await progress()
    check('Pausing freezes the shore and belly at the saved time while the tools are open', frozen(stopped, elapsed))
    await page.keyboard.press('Escape')
    await tools.waitFor({ state: 'hidden' })
    const breath = await guide.evaluate(inspectBreath)
    check('The eyes close once and reopen at the end without a second outline over the pupils', breath.eyes)
    check('The head, body, both hands and feet hold their seated pose throughout a breath', breath.steady)
    check('The moon and foam advance for four seconds and retreat for six', breath.sun && breath.foam)
    check('Only a small belly rise follows the breath and returns to rest',
      breath.belly && breath.travel > 0.001 && breath.travel < 0.05)
    await page.setViewportSize({ width: 320, height: 568 })
    check('On a short phone the paused clock fits between Tools and Settings', await page.locator('.fp-digits').evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const digits = range.getBoundingClientRect()
      const controls = [...document.querySelectorAll('.home .fp-top button')]
      return digits.width > 0 && controls.length === 2 && controls.every(button => {
        const b = button.getBoundingClientRect()
        return b.width >= 44 && b.height >= 44 && (b.right <= digits.left || b.left >= digits.right || b.bottom <= digits.top)
      })
    }))
    await page.setViewportSize({ width: 375, height: 812 })
    await page.clock.fastForward(90_000)
    const held = await progress()
    check('Paused time advances neither the guide nor its animations',
      frozen(held, elapsed) && held.length === stopped.length && held.every((track, i) => Math.abs(track.ms - stopped[i].ms) < 1) &&
      (await saved()).timer.session.remainingMs === paused.remainingMs)
    await page.reload()
    await button('继续引导').waitFor()
    const restored = (await saved()).timer.session
    check('Pause and reload preserve the night sky, exact guide and remaining time', restored.status === 'paused' &&
      restored.id === id && restored.remainingMs === paused.remainingMs && restored.remainingMs > 0 &&
      await phase.innerText() === '已暂停' && frozen(await progress(), elapsed) &&
      await coast.getAttribute('data-night') === night && await moonOpacity() > 0)
    // The sky follows wall time through dawn even though the playhead is frozen.
    const dawn = Date.parse('2026-12-13T06:00:00+08:00')
    await page.clock.fastForward(dawn - await page.evaluate(() => Date.now()))
    await guide.locator('.tide-coast[data-night="0.5"]').waitFor()
    check('At local dawn the paused shore is halfway between night and day',
      await phase.innerText() === '已暂停' && frozen(await progress(), elapsed))
    await page.clock.fastForward(60 * 60_000)
    await guide.locator('.tide-coast[data-night="0"]').waitFor()
    const morning = (await saved()).timer.session
    check('Daylight removes the moon without spending any paused breathing time',
      await moonOpacity() === 0 && morning.id === id && morning.status === 'paused' &&
      morning.remainingMs === paused.remainingMs && frozen(await progress(), elapsed))
    const daylight = await guide.evaluate(inspectBreath)
    check('The morning sun and foam still follow the same breathing cycle', daylight.sun && daylight.foam)
    await button('继续引导').tap()
    await button('暂停引导').waitFor()
    const deadline = (await saved()).timer.session.deadline
    const seek = async elapsed => page.clock.fastForward(deadline - 60_000 + elapsed - await page.evaluate(() => Date.now()))
    await seek(7500)
    const resumed = await progress()
    const runningMs = 60_000 - (deadline - await page.evaluate(() => Date.now()))
    check('Resuming the same guide advances the original exhale without restarting the scene',
      (await saved()).timer.session.id === id && await phase.innerText() === '呼气' && resumed.length >= 3 &&
      resumed.every(track => track.state === 'running' && track.ms > elapsed && Math.abs(track.ms - runningMs) < 1000))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('.app[data-reduced-motion="true"]').waitFor()
    check('Reduced motion keeps daylight and the resumed phase but stops every guide animation',
      await coast.getAttribute('data-night') === '0' && await moonOpacity() === 0 && await phase.innerText() === '呼气' && !await tracks())
    for (let i = 1; i < 6; i++) {
      await seek(i * 10_000 + 500)
      await live.filter({ hasText: '吸气' }).waitFor()
      const inhale = await phase.innerText()
      await seek(i * 10_000 + 4500)
      await live.filter({ hasText: '呼气' }).waitFor()
      check(`Breath ${i + 1} follows the original schedule without animation or a second timer`,
        inhale === '吸气' && await phase.innerText() === '呼气' && !await tracks() && (await saved()).timer.session.id === id)
    }
    await seek(125_000)
    await button('开始专注').waitFor()
    await page.reload()
    await button('开始专注').waitFor()
    const final = await saved()
    check('Returning to focus preparation keeps the same morning light', await scenery.getAttribute('data-night') === '0')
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
