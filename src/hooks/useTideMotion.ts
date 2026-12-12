import { useLayoutEffect, useRef } from 'react'
import { rhythm } from '../data/tide'
import { TIDE_MS } from '../logic/tide'

/** Let the compositor draw between clock readings. Correct drift on recovery or a time jump.
 * No animation callback has a timer command, and no drawing is recreated on a tick. */
export function useTideMotion(elapsedMs: number, paused: boolean, reduced: boolean) {
  const art = useRef<SVGSVGElement>(null)
  const tracks = useRef<Animation[]>([])
  useLayoutEffect(() => {
    const svg = art.current
    if (!svg || reduced || !svg.animate) return
    const rise = rhythm.inhaleMs / rhythm.cycleMs
    const easing = 'cubic-bezier(.37,0,.63,1)'
    const move = (part: string, high: string) => {
      const layer = svg.querySelector(part)!
      return layer.animate([
        { transform: 'none', easing },
        { transform: high, offset: rise, easing },
        { transform: 'none' },
      ], { duration: rhythm.cycleMs, iterations: TIDE_MS / rhythm.cycleMs, fill: 'both' })
    }
    tracks.current = [
      move('.tide-rings', 'scale(1.13)'),
      move('.tide-sun', 'translateY(-16px)'),
      move('.tide-far', 'translate(-24px, -31px)'),
      move('.tide-near', 'translate(28px, -32px)'),
      move('.tide-foam', 'translate(-14px, -35px)'),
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
