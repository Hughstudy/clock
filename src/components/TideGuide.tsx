import { memo, type ReactNode, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { tideCopy as copy } from '../data/tide'
import type { TideLight } from '../data/tide-light'
import { useHeadSpeech } from '../hooks/useHeadSpeech'
import { useTideMotion } from '../hooks/useTideMotion'
import type { SurfStatus } from '../adapters/tide-sound'
import type { TideView } from '../logic/tide'
import { TimerActionButton } from './TimerActionButton'
import { TideCompanion } from './companion/TideCompanion'
import { TideCoast, TideOrb } from './companion/TideCoast'
import '../styles/tide.css'

interface InvitationProps {
  sessionId: string
  voiceRef: RefObject<HTMLElement>
  readable: boolean
  disabled: boolean
  onAccept: () => void
  onDecline: () => void
}

/** A suggestion in the companion's voice. The clock, journal and controls remain usable. */
export function TideInvitation({ sessionId, voiceRef, readable, disabled, onAccept, onDecline }: InvitationProps) {
  const bubble = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(true)
  const inScene = fits && !readable
  useHeadSpeech(bubble, copy.ask, setFits, 'requested')
  useLayoutEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) onDecline()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [onDecline])
  const content = <div className="tide-question" role="group" aria-label={copy.ask}>
    <p>{copy.ask}</p>
    <div className="tide-answers">
      <TimerActionButton identity={sessionId} className="pill pill--solid" disabled={disabled} onActivate={onAccept}>{copy.accept}</TimerActionButton>
      <button type="button" className="text-action" onClick={onDecline}>{copy.decline}</button>
    </div>
  </div>
  return <>
    <div ref={bubble} className="fp-head-speech tide-bubble" data-visible={inScene} aria-hidden={!inScene} {...(!inScene ? { inert: '' } : {})}>
      {content}
    </div>
    {!inScene && voiceRef.current && createPortal(content, voiceRef.current)}
  </>
}

/** A gesture here can retry a blocked output without touching the running timer. */
export function TideSoundButton({ status, toggle }: { status: SurfStatus; toggle: () => void }) {
  const playing = status === 'playing'
  const blocked = status === 'blocked'
  const hint = blocked ? copy.blocked : playing ? copy.playing : copy.play
  return <button type="button" className="pill pill--glass tide-sound" aria-label={copy.surf}
    aria-pressed={playing} aria-describedby="tide-audio-hint" title={hint} data-sound={status} onClick={toggle}>
    <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9h4l5-4v14l-5-4H3Z" />
      {playing ? <path d="M15.5 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12" /> : <path d="m16 10 5 5m0-5-5 5" />}
    </svg>
    <span aria-hidden="true">{blocked ? copy.retry : copy.surf}</span>
    <span className="sr-only" id="tide-audio-hint">{hint}</span>
  </button>
}

interface GuideProps {
  tide: TideView
  light: TideLight
  paused: boolean
  active: boolean
  reducedMotion: boolean
  journal: ReactNode
}

/** The sand, journal and sitter share one ground plane, separate from the tide. */
const SeatedCompanion = memo(function SeatedCompanion({ shadow }: { shadow: string }) {
  return <svg className="tide-figure" viewBox="0 276 390 312" aria-hidden="true" strokeLinecap="round">
    <ellipse cx="185" cy="550" rx="141" ry="20" fill={shadow} opacity=".18"/>
    <ellipse cx="185" cy="550" rx="116" ry="14" fill={shadow} opacity=".22"/>
    <g transform="translate(347 546) rotate(19)">
      <ellipse cy="6" rx="14" ry="3.6" fill="#b98162" opacity=".33"/>
      <path d="M-4 6 Q-17 -1 -11 -5 Q-11 -10 -6 -9 Q-3 -13 1 -10 Q7 -12 9 -7 Q16 -5 10 1 L3 6Z" fill="#ffb190" stroke="#dc8f77" strokeWidth="1.1"/>
      <path d="M-9 -4 L-3 4 M-5 -8L-2 4 M0 -8V4 M5 -8L2 4 M10 -4L4 3" fill="none" stroke="#ffe3b8" strokeWidth="2.2"/>
    </g>
    <g transform="translate(46 468) rotate(-13)">
      <ellipse cy="4.5" rx="9" ry="2" fill="#bb815f" opacity=".36"/>
      <path d="M-8 3Q-7 -1 -3 -2Q3 -6 7 1Q8 6 -8 3" fill="#95b8ab"/>
      <path d="M-5 1Q1 -3 3 -1" stroke="#e0ead6" strokeWidth="1.6" fill="none"/>
    </g>
    <TideCompanion/>
  </svg>
})

export function TideGuide({ tide, light, paused, active, reducedMotion, journal }: GuideProps) {
  const art = useTideMotion(tide.elapsedMs, paused || !active, reducedMotion)
  const [pat, setPat] = useState(0)
  return <div ref={art} className="tide-guide" data-phase={tide.phase} data-paused={paused}>
    <TideCoast light={light}/>
    <div className="tide-cue">
      <TideOrb light={light}/>
      <strong>{paused ? '已暂停' : copy[tide.phase]}</strong>
      {!paused && tide.seconds > 0 && <span>{tide.seconds} 秒</span>}
    </div>
    <div className="tide-seat">
      <SeatedCompanion shadow={light.colors.shadow}/>
      <button type="button" className="tide-pat" aria-label="摸摸蓝色伙伴" onClick={() => setPat(n => n + 1)}>
        {(pat > 0 || reducedMotion) && <svg key={pat} aria-hidden="true" viewBox="-16 -13 32 28">
          <path d="M0 -6 C-9 -16 -17 -2 0 10 C17 -2 9 -16 0 -6Z" fill="#ffbaa4" stroke="#a6624f" strokeWidth="1.5"/>
        </svg>}
      </button>
      {journal}
    </div>
  </div>
}
