import { describe, expect, it } from 'vitest'
import { rhythm, startTide } from '../data/tide'
import { TIDE_MS, tideRhythm, tideView } from './tide'

const at = (elapsed: number) => tideView(startTide.phase, TIDE_MS, TIDE_MS, TIDE_MS - elapsed, rhythm)

describe('one minute of tidal breathing', () => {
  it('uses six complete 4/6 rhythms without a hold or a seventh inhale', () => {
    expect(startTide.durationMinutes * 60_000).toBe(TIDE_MS)
    for (let cycle = 0; cycle < 6; cycle++) {
      const start = cycle * 10_000
      expect(at(start)).toEqual({ phase: 'inhale', seconds: 4, elapsedMs: start })
      expect(at(start + 3999)).toMatchObject({ phase: 'inhale', seconds: 1 })
      expect(at(start + 4000)).toMatchObject({ phase: 'exhale', seconds: 6 })
      expect(at(start + 9999)).toMatchObject({ phase: 'exhale', seconds: 1 })
    }
    expect(at(60_000)).toEqual({ phase: 'finished', seconds: 0, elapsedMs: 60_000 })
  })

  it('can seek, pause or recover from any remaining time without counting ticks', () => {
    expect(at(-100)).toEqual(at(0))
    expect(at(301_500)).toEqual(at(TIDE_MS))
    expect(at(45_220)).toEqual({ phase: 'exhale', seconds: 5, elapsedMs: 45_220 })
    expect(at(12_700)).toEqual({ phase: 'inhale', seconds: 2, elapsedMs: 12_700 })
  })

  it('leaves focus, long breaks, longer legacy breaks and changed totals alone', () => {
    for (const phase of ['longBreak', 'focus'] as const) expect(tideView(phase, TIDE_MS, TIDE_MS, TIDE_MS, rhythm)).toBeNull()
    for (const [initial, total] of [[1, 4], [5, 1], [5, 5]] as const) {
      expect(tideView('shortBreak', initial * TIDE_MS, total * TIDE_MS, TIDE_MS, rhythm)).toBeNull()
    }
  })

  it('rejects invalid timing and incomplete final cycles', () => {
    for (const input of [0, -1, 0.5, NaN, Infinity, 5000]) expect(() => tideRhythm(input, 6000)).toThrow()
  })
})
