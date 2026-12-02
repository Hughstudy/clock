import { useMemo } from 'react'
import { focusCopy as copy } from '../data/focus-copy'
import { validateDurationDraft } from '../hooks/useDurationChoice'
import { useDurationRuler } from '../hooks/useDurationRuler'
import { elapsedClock } from './format'
import '../styles/duration-picker.css'

interface Props {
  draft: string
  minutes: number
  min: number
  max: number
  /** Preparation already shows its live value in the clock beside this ruler. */
  compact?: boolean
  label?: string
  /** The same ruler edits the active segment's remaining time when this context is provided. */
  current?: { elapsedMs: number; paused: boolean; isRest: boolean; submitting: boolean }
  onChange: (value: string) => void
  onApply: (value: number) => void
}

export function DurationRuler({ draft, minutes, min, max, compact = false, label = '时长刻度尺', current, onChange, onApply }: Props) {
  const checked = validateDurationDraft(draft, min, max)
  const fallback = Math.min(max, Math.max(min, minutes))
  const value = checked.ok ? checked.minutes : fallback
  const validHint = current ? copy.remainingTotal(elapsedClock(current.elapsedMs + value * 60000)) : copy.rulerHint
  const applyLabel = !current ? copy.useDuration
    : current.submitting ? '正在调整…'
    : checked.ok ? copy.applyRemaining(value, current.paused) : '应用剩余时间'
  const { readValue, ...ruler } = useDurationRuler({ value: checked.ok ? checked.minutes : null, min, max, onChange: next => onChange(String(next)) })
  const ticks = useMemo(() => Array.from({ length: max - min + 1 }, (_, index) => {
    const minute = min + index
    return <span key={minute} className={minute % 5 === 0 ? 'duration-ruler__tick duration-ruler__tick--major' : 'duration-ruler__tick'}>
      {minute % (compact ? 5 : 15) === 0 && <b>{minute}</b>}
    </span>
  }), [min, max, compact])
  return <form className={compact ? 'duration-ruler duration-ruler--compact' : 'duration-ruler'} aria-busy={current?.submitting || undefined} onSubmit={event => {
    event.preventDefault()
    if (checked.ok && !current?.submitting) onApply(compact ? readValue() : checked.minutes)
  }}>
    <div className="duration-ruler__frame" {...(current?.submitting ? { inert: '' } : {})}>
      <div {...ruler} className="duration-ruler__track" data-initial-focus role="slider" tabIndex={0}
        aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={copy.minutes(value)}>
        <span className="duration-ruler__spacer" aria-hidden="true" />{ticks}<span className="duration-ruler__spacer" aria-hidden="true" />
      </div>
      <i className="duration-ruler__marker" aria-hidden="true" />
    </div>
    {compact ? <button type="submit" className="duration-ruler__done" aria-label="完成时长调整" disabled={!checked.ok || current?.submitting}>
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
    </button> : <>
    <p id="custom-minutes-hint" className={checked.ok ? 'fp-hint' : 'fp-hint fp-hint--error'}>
      {checked.ok ? validHint : copy.durationError(min, max)}
      {!checked.ok && <button type="button" className="text-action" onClick={() => onChange(String(fallback))}>{copy.restoreDuration}</button>}
    </p>
    <div className="duration-ruler__footer">
      <label><input id="custom-minutes" inputMode="numeric" enterKeyHint="done" value={draft}
        aria-label={current ? `${current.isRest ? '休息' : '专注'}剩余分钟数` : '专注分钟数'} aria-invalid={!checked.ok} aria-describedby="custom-minutes-hint"
        readOnly={current?.submitting}
        onFocus={event => event.currentTarget.select()} onChange={event => onChange(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault() }} /> 分钟</label>
      <button type="submit" className="pill pill--solid" disabled={!checked.ok || current?.submitting}>
        {applyLabel}
      </button>
    </div>
    </>}
  </form>
}
