/** Exercise the real Web Audio graph. Measure its output before a muted test destination. */
export async function checkTideSound(browser, url, check) {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, reducedMotion: 'reduce' })
  const errors = []
  context.on('page', page => {
    page.setDefaultTimeout(6500)
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  })
  await context.addInitScript(() => {
    const connect = AudioNode.prototype.connect
    const start = AudioBufferSourceNode.prototype.start
    const monitors = []
    window.surfStarts = []
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.surfStarts.push({ offset: args[1], length: this.buffer.duration })
      return start.apply(this, args)
    }
    AudioNode.prototype.connect = function (to, ...args) {
      if (to !== this.context.destination) return connect.call(this, to, ...args)
      const analyser = this.context.createAnalyser(), mute = this.context.createGain()
      mute.gain.value = 0
      monitors.push(analyser)
      connect.call(this, analyser)
      connect.call(analyser, mute)
      connect.call(mute, to)
      return to
    }
    window.surfPeak = () => {
      let peak = 0
      for (const monitor of monitors) {
        if (monitor.context.state !== 'running') continue
        const samples = new Float32Array(monitor.fftSize)
        monitor.getFloatTimeDomainData(samples)
        for (const s of samples) peak = Math.max(peak, Math.abs(s))
      }
      return peak
    }
  })
  const snapshot = page => page.evaluate(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')))
  const button = (p, name) => p.getByRole('button', { name, exact: true })
  const playing = p => p.locator('.tide-sound[aria-pressed=true]').waitFor()
  const starts = p => p.evaluate(() => window.surfStarts)
  try {
    const p = await context.newPage()
    await p.goto(url)
    await button(p, '潮汐呼吸').tap()
    const toggle = button(p, '海浪声')
    await toggle.waitFor()
    const start = await snapshot(p)
    check('Tide and end chime both start silent', !start.settings.tideSoundEnabled && !start.settings.soundEnabled && !(await starts(p)).length)
    await toggle.tap()
    await playing(p)
    await p.waitForFunction(() => window.surfPeak() > .0001)
    const current = await snapshot(p)
    check('A direct tap produces real surf without affecting the deadline, chime or reduced motion',
      current.settings.tideSoundEnabled && !current.settings.soundEnabled && start.timer.session.deadline === current.timer.session.deadline &&
      await p.locator('.app[data-reduced-motion=true]').count() === 1 && (await starts(p)).length === 3)
    const peer = await context.newPage()
    await peer.goto(url)
    await button(peer, '暂停引导').waitFor()
    check('A passive tab never echoes the saved preference', !(await starts(peer)).length)
    await peer.close()
    await button(p, '暂停引导').tap()
    await button(p, '继续引导').waitFor()
    await p.waitForFunction(() => window.surfPeak() === 0)
    const paused = (await snapshot(p)).timer.session
    // A second immediate touch on the same target is correctly suppressed as a double tap.
    await button(p, '继续引导').press('Enter')
    await playing(p)
    const offsets = await starts(p)
    check('Pause silences the graph and resume seeks to the same breath', offsets.length === 6 &&
      Math.abs(offsets[3].offset - (60 - paused.remainingMs / 1000) % offsets[3].length) < .4)
    await button(p, '设置').click()
    const pref = p.getByRole('switch', { name: '潮汐呼吸海浪声', exact: true })
    await pref.waitFor()
    await p.waitForFunction(() => window.surfPeak() === 0)
    check('Leaving the guide quiets surf and both preferences retain their own value',
      await pref.isChecked() && !await p.getByRole('switch', { name: '到时提示音', exact: true }).isChecked())
    await p.keyboard.press('Escape')
    await playing(p)
    await p.reload()
    await toggle.waitFor()
    check('Reload restores the running guide without autoplay', !(await starts(p)).length && (await snapshot(p)).settings.tideSoundEnabled)
    await toggle.press('Enter')
    await playing(p)
    await toggle.press('Space')
    await p.waitForFunction(() => !JSON.parse(localStorage.getItem('whale-focus:snapshot')).settings.tideSoundEnabled && window.surfPeak() === 0)
    await toggle.tap()
    await playing(p)
    await button(p, '结束引导').click()
    await button(p, '开始专注').waitFor()
    await p.waitForFunction(() => window.surfPeak() === 0)
    check('Ending surf leaves exactly one rest memory and no audio', (await snapshot(p)).restMemories.length === 1)
    await button(p, '开始专注').tap()
    await button(p, '结束专注').tap()
    await button(p, '确认结束').tap()
    await button(p, '好呀').tap()
    await playing(p)
    check('The invitation honors the same saved surf preference', (await snapshot(p)).settings.tideSoundEnabled)
    await p.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await p.waitForFunction(() => window.surfPeak() === 0)
    await button(p, '结束引导').tap()
    await button(p, '开始专注').waitFor()
    await p.evaluate(() => {
      window.RealAudioContext = window.AudioContext
      window.AudioContext = class { resume() { return Promise.reject(new Error('Playback blocked')) } }
    })
    await button(p, '潮汐呼吸').press('Enter')
    await button(p, '暂停引导').waitFor()
    await p.locator('.tide-sound[data-sound=blocked]').waitFor()
    const blocked = await snapshot(p)
    await p.evaluate(() => { window.AudioContext = window.RealAudioContext })
    await toggle.tap()
    await playing(p)
    check('Blocked playback can retry without restarting or altering the saved choice', blocked.settings.tideSoundEnabled &&
      blocked.timer.session.deadline === (await snapshot(p)).timer.session.deadline)
    await button(p, '结束引导').tap()
    await button(p, '开始专注').waitFor()
    check('Tide sound has no page or console errors', errors.length === 0)
  } finally {
    if (errors.length) console.error(errors)
    await context.close()
  }
}
