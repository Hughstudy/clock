import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { tideCopy as copy } from '../data/tide'
import { useHeadSpeech } from '../hooks/useHeadSpeech'
import { useTideMotion } from '../hooks/useTideMotion'
import type { SurfStatus } from '../adapters/tide-sound'
import type { TideView } from '../logic/tide'
import { TimerActionButton } from './TimerActionButton'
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

/** A small seascape in the speech reserve. Only the water, sun and outer ripples move. */
export function TideGuide({ tide, paused, reducedMotion }: { tide: TideView; paused: boolean; reducedMotion: boolean }) {
  const art = useTideMotion(tide.elapsedMs, paused, reducedMotion)
  return <div className="tide-guide" data-phase={tide.phase} data-paused={paused}>
    <svg ref={art} viewBox="0 0 180 180" aria-hidden="true" fill="none">
      <defs>
        <clipPath id="tide-port"><circle cx="90" cy="90" r="72"/></clipPath>
        <linearGradient id="tide-sky" x2="0" y2="1">
          <stop stopColor="#ddf5ff"/><stop offset=".62" stopColor="#fff4d7"/><stop offset="1" stopColor="#ffc78e"/>
        </linearGradient>
        <linearGradient id="tide-water" x2="0" y2="1">
          <stop stopColor="#65c7d1"/><stop offset=".65" stopColor="#4593ce"/><stop offset="1" stopColor="#397cb9"/>
        </linearGradient>
      </defs>
      <g className="tide-rings" stroke="#fffdf1">
        <circle cx="90" cy="90" r="78" strokeWidth="2" strokeOpacity=".68"/>
        <circle cx="90" cy="90" r="74" strokeWidth="6" strokeOpacity=".36"/>
      </g>
      <g clipPath="url(#tide-port)">
        <circle cx="90" cy="90" r="72" fill="url(#tide-sky)"/>
        <g className="tide-sun" fill="#ffca77">
          <circle cx="90" cy="70" r="37" opacity=".16"/>
          <circle cx="90" cy="70" r="29" opacity=".3"/>
          <circle cx="90" cy="70" r="22" fill="#ffda88"/>
        </g>
        <path d="M22 73 q5 -5 12 -4 q8 -11 16 0 q10 0 13 4z M113 54 q4 -5 11 -4 q8 -9 14 0 q7 0 10 4z" fill="#fff" opacity=".84"/>
        <path d="M41 57 q4 -1 7 3 q2 -5 6 -6 M55 46 q3 0 5 3 q1 -4 4 -5" stroke="#467591" strokeWidth="1.5" strokeLinecap="round"/>
        <path d="M5 89 Q27 79 45 95 T84 107 L0 121 M184 81 Q151 72 133 93 T97 108 L180 121" fill="#a8d6cb"/>
        <g className="tide-far">
          <path d="M-20 107 Q19 92 59 106 T137 106 T218 108 V202 H-20Z" fill="#8bd7da" stroke="#fff8df" strokeWidth="2"/>
        </g>
        <g className="tide-near">
          <path d="M-44 115 Q-4 125 45 111 T133 112 T207 111 V204 H-44Z" fill="url(#tide-water)"/>
          <path d="M27 120h11m-5 5h19m65 -6h13m-5 6h5" stroke="#f7fff4" strokeLinecap="round" strokeWidth="2" opacity=".8"/>
        </g>
        <g className="tide-foam">
          <path d="M-15 129 Q20 120 72 130 T159 128 T204 124 V210 H-15Z" fill="#387fc1" fillOpacity=".52" stroke="#9de4e4" strokeWidth="1.5"/>
          <path d="M79 118h31m-24 6h17m-20 7h24m-15 6h7m-37 5h10m55 -6h9" stroke="#fff6c9" strokeWidth="2.6" strokeLinecap="round"/>
        </g>
      </g>
      <circle cx="90" cy="90" r="72" stroke="#fffdf4" strokeWidth="3"/>
    </svg>
    <div className="tide-cue">
      <strong>{paused ? '已暂停' : copy[tide.phase]}</strong>
      {!paused && tide.seconds > 0 && <span>{tide.seconds} 秒</span>}
    </div>
  </div>
}
