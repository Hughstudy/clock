import type { Phase } from './types'

/** A visualization of a one-minute short break. No separate timer or completion event. */
export const TIDE_MINUTES = 1
export const TIDE_MS = TIDE_MINUTES * 60_000
export interface TideRhythm { inhaleMs: number; cycleMs: number }

export function tideRhythm(inhaleMs: number, exhaleMs: number): TideRhythm {
  const cycleMs = inhaleMs + exhaleMs
  if (![inhaleMs, exhaleMs].every(ms => Number.isInteger(ms) && ms > 0) || TIDE_MS % cycleMs !== 0) {
    throw new Error('A tidal rhythm must fill one minute with complete breaths')
  }
  return Object.freeze({ inhaleMs, cycleMs })
}

export function isTide(phase: Phase, initialMs: number, totalMs: number) {
  return phase === 'shortBreak' && initialMs === TIDE_MS && totalMs === TIDE_MS
}

export function tideView(phase: Phase, initialMs: number, totalMs: number, remainingMs: number, rhythm: TideRhythm) {
  // Leave longer legacy timers and prior in-session adjustments intact.
  if (!isTide(phase, initialMs, totalMs)) return null
  const elapsedMs = Math.max(0, Math.min(TIDE_MS, TIDE_MS - remainingMs))
  const { cycleMs, inhaleMs } = rhythm
  const offset = elapsedMs % cycleMs
  const inhaling = offset < inhaleMs
  return {
    elapsedMs,
    phase: elapsedMs >= TIDE_MS ? 'finished' as const : inhaling ? 'inhale' as const : 'exhale' as const,
    seconds: elapsedMs >= TIDE_MS ? 0 : Math.ceil(((inhaling ? inhaleMs : cycleMs) - offset) / 1000),
  }
}

export type TideView = NonNullable<ReturnType<typeof tideView>>
