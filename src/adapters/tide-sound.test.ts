import { describe, expect, it, vi } from 'vitest'
import { createTideSound } from './tide-sound'
import { scheduleSurf, surfCurves } from './tide-wave'

class RunningAudio {
  state = 'running'
  resume = async () => {}
  close = async () => {}
}

function setup() {
  const stop = vi.fn()
  const schedule = vi.fn((_context: BaseAudioContext, elapsedMs: number) => ({ position: () => elapsedMs, stop }))
  const player = createTideSound(() => RunningAudio as unknown as typeof AudioContext, schedule)
  return { player, stop, schedule }
}

describe('local tide sound', () => {
  it('never schedules a restored or different session, even after a gesture for another ID', () => {
    const { player, schedule } = setup()
    expect(player.sync('previous', 0, true)).toBe('off')
    player.arm('mine')
    expect(player.sync('peer', 1234, true)).toBe('off')
    expect(player.sync('mine', 1234, true)).toBe('off')
    expect(schedule).not.toHaveBeenCalled()
  })

  it('keeps a continuous graph between readings, seeks on a jump, and silences it on leaving', () => {
    const { player, stop, schedule } = setup()
    player.arm('mine')
    expect(player.sync('mine', 0, true)).toBe('playing')
    player.sync('mine', 250, true)
    expect(schedule).toHaveBeenCalledTimes(1)
    player.sync('mine', 18500, true)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(schedule).toHaveBeenLastCalledWith(expect.any(RunningAudio), 18500)
    expect(player.sync('mine', 19000, false)).toBe('off')
    expect(stop).toHaveBeenCalledTimes(2)
    player.sync('mine', 30100, true)
    expect(schedule).toHaveBeenLastCalledWith(expect.any(RunningAudio), 30100)
    player.release(true)
    expect(stop).toHaveBeenLastCalledWith(true)
    expect(player.sync('mine', 33500, true)).toBe('off')
  })

  it('does not emit a late wave after expiry or after a pending unlock was discarded', async () => {
    const { player, stop } = setup()
    player.arm('mine')
    player.sync('mine', 50000, true)
    expect(player.sync('mine', 60000, true)).toBe('off')
    expect(stop).toHaveBeenCalledOnce()
    expect(scheduleSurf({} as BaseAudioContext, 59998)).toBeNull()
    let resolve!: () => void
    const waiting = new Promise<void>(done => { resolve = done })
    class PendingAudio extends RunningAudio {
      state = 'suspended'
      resume = () => waiting
    }
    const schedule = vi.fn()
    const pending = createTideSound(() => PendingAudio as unknown as typeof AudioContext, schedule)
    pending.arm('mine')
    pending.release(true)
    resolve()
    await waiting
    expect(pending.sync('mine', 0, true)).toBe('off')
    expect(schedule).not.toHaveBeenCalled()
  })

  it('contains missing, denied and broken audio paths', async () => {
    class Denied extends RunningAudio { resume = async () => { throw new Error('denied') } }
    const missing = createTideSound(() => undefined)
    const denied = createTideSound(() => Denied as unknown as typeof AudioContext)
    const broken = createTideSound(() => RunningAudio as unknown as typeof AudioContext, () => { throw new Error('no buffers') })
    for (const player of [missing, denied, broken]) {
      player.arm('mine')
      await Promise.resolve()
      expect(player.sync('mine', 0, true)).toBe('blocked')
      player.release()
    }
  })

  it('swells to each four-second crest, recedes for six, and reconstructs the same water after a seek', () => {
    const curves = surfCurves(0, 60)
    const hz = (curves.swell.length - 1) / 60
    for (let t = 0; t < 60; t += 10) {
      for (const values of [curves.swell, curves.wash, curves.foam]) {
        const crest = values[(t + 4) * hz]!
        expect(crest).toBeGreaterThan(4 * values[t * hz]!)
        expect(crest).toBeGreaterThan(4 * values[(t + 10) * hz]!)
      }
    }
    const tail = surfCurves(37250, 22.75)
    expect(tail.foam).toEqual(curves.foam.slice(37.25 * hz))
    expect(tail.cutoff).toEqual(curves.cutoff.slice(37.25 * hz))
  })
})
