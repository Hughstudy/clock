import { useLayoutEffect, useRef } from 'react'
import { rhythm } from '../data/tide'
import { TIDE_MS } from '../logic/tide'

/** One absolute playhead for the six swells and the two one-off expressions.
 * No animation callback can start, end or extend the session. */
export function useTideMotion(elapsedMs: number, paused: boolean, reduced: boolean) {
  const art = useRef<HTMLDivElement>(null)
  const tracks = useRef<Animation[]>([])
  useLayoutEffect(() => {
    const root = art.current
    if (!root || reduced || !root.animate) return
    const rise = rhythm.inhaleMs / rhythm.cycleMs
    const easing = 'cubic-bezier(.37,0,.63,1)'
    const breathe = (part: string, low: Keyframe, high: Keyframe) =>
      root.querySelector(part)!.animate([{ ...low, easing }, { ...high, offset: rise, easing }, low],
        { duration: rhythm.cycleMs, iterations: TIDE_MS / rhythm.cycleMs, fill: 'both' })
    const expression = (part: string, open: Keyframe, closed: Keyframe, from = 100, to = 750) =>
      root.querySelector(part)!.animate([
        { ...open, offset: 0 },
        { ...open, offset: from / TIDE_MS, easing },
        { ...closed, offset: to / TIDE_MS },
        { ...closed, offset: 1 - to / TIDE_MS, easing },
        { ...open, offset: 1 - from / TIDE_MS }, open,
      ], { duration: TIDE_MS, fill: 'both' })

    tracks.current = [
      breathe('.tide-sun', { transform: 'scale(.795)' }, { transform: 'scale(1.09)' }),
      breathe('.tide-foam', { transform: 'none' }, { transform: 'translateY(36px)' }),
      breathe('.tide-froth', { transform: 'none' }, { transform: 'translate(-8px, 34px)' }),
      breathe('.tide-glints', { transform: 'none' }, { transform: 'translate(4px, 1.4px)' }),
      // Only the white patch moves, about two CSS pixels at the reference size.
      breathe('.tide-belly', { transform: 'none' }, { transform: 'scale(1.013, 1.033)' }),
      breathe('.tide-belly-glow', { opacity: .09 }, { opacity: .23 }),
      // Bring the pupils level with the lid arcs before switching the two
      // drawings. The catchlights disappear before the closed line fills in.
      expression('.tide-awake', { transform: 'none' }, { transform: 'translateY(2px) scaleY(.12)' }, 100, 630),
      expression('.tide-awake', { opacity: 1 }, { opacity: 0 }, 545, 625),
      expression('.tide-lids', { opacity: 0 }, { opacity: 1 }, 580, 685),
      expression('.tide-smile', { transform: 'scale(1.16, 1.33)' }, { transform: 'none' }),
    ]
    return () => {
      tracks.current.forEach(track => track.cancel())
      tracks.current = []
    }
  }, [reduced])

  useLayoutEffect(() => {
    for (const track of tracks.current) {
      const drift = Math.abs(Number(track.currentTime) - elapsedMs)
      if (paused || track.playState === 'paused' || drift > 280) track.currentTime = elapsedMs
      if (paused) track.pause()
      else if (track.playState === 'paused') track.play()
    }
  }, [elapsedMs, paused, reduced])
  return art
}
