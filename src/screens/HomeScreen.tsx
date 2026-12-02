import { focusCopy as copy } from '../data/focus-copy'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { EncouragementReader } from '../components/EncouragementReader'
import { DurationRuler } from '../components/DurationRuler'
import { RemainingTimeEditor, type RemainingEdit } from '../components/RemainingTimeEditor'
import { ShortCompanionMessage } from '../components/ShortCompanionMessage'
import { FocusPanel } from '../components/FocusPanel'
import { PauseTools } from '../components/PauseTools'
import { ConfirmPopover } from '../components/ConfirmPopover'
import { formatClock, formatElapsedParts, formatMinutes, PHASE_LABELS, spokenClock } from '../components/format'
import { ThoughtPanel } from '../components/ThoughtPanel'
import { TimerActionButton } from '../components/TimerActionButton'
import { BlueCompanion } from '../components/companion/BlueCompanion'
import { CompanionFeedback } from '../components/companion/CompanionFeedback'
import { SceneRecordBook } from '../components/scene-journal/SceneRecordBook'
import { sceneSettingFor } from '../components/companion/CompanionScenery'
import { useSceneLight } from '../hooks/companion/useSceneLight'
import type { SaveState, Thought } from '../contracts/focus'
import type { QuoteFavoritesController } from '../contracts/favorites'
import { uiText } from '../data/ui-copy'
import type { useFeedback } from '../hooks/useFeedback'
import { useDurationChoice, validateDurationDraft } from '../hooks/useDurationChoice'
import { useFocusTaskBack } from '../hooks/useFocusTaskBack'
import { useFocusChrome } from '../hooks/useFocusChrome'
import { useFocusLayout } from '../hooks/useFocusLayout'
import { useSceneFit } from '../hooks/useSceneFit'
import { spec } from '../data/spec'
import type { SessionResult, UserAction } from '../hooks/useClockApp'
import type { Thoughts } from '../hooks/useThoughts'
import type { TimerView } from '../hooks/useViews'

type Panel = 'tools' | 'duration' | 'remaining' | 'end' | 'thought' | 'thoughts' | 'encouragement' | 'message' | 'status' | null
type RestPhase = 'shortBreak' | 'longBreak'

interface Props {
  active: boolean
  view: TimerView
  result: SessionResult | null
  linkedThoughts: readonly Thought[]
  /** Count of default-duration changes requested so far; orders them against picks here. */
  defaultsIntent: number
  companion: ReturnType<typeof useFeedback>
  thoughts: Thoughts
  reducedMotion: boolean
  canEdit: boolean
  saveState: SaveState
  timerPending?: boolean
  favorites?: QuoteFavoritesController
  onTaskChange?: (busy: boolean) => void
  systemNoticeSummary?: string | null
  systemNotices?: ReactNode
  dispatch: (action: UserAction) => void | Promise<boolean>
  onSettings: () => void
  onOpenRecords: () => void
}

const titles = { duration: copy.durationTitle, end: copy.endQuestion, thought: copy.write,
  thoughts: copy.sessionThoughts, encouragement: copy.encouragementTitle, message: copy.encouragementTitle, status: copy.statusTitle }

/**
 * The companion's scene fills the screen; one cream plate below it carries the
 * time, the choices for this moment and grouped timer controls. Input, reading,
 * confirmation and data details share one local task surface.
 */
export function HomeScreen({ active, view, result, linkedThoughts, defaultsIntent, companion, thoughts,
  reducedMotion, canEdit, saveState, timerPending = false, favorites, onTaskChange, systemNoticeSummary = null, systemNotices, dispatch, onSettings, onOpenRecords }: Props) {
  const [task, setTask] = useState<Panel>(null)
  const choice = useDurationChoice(defaultsIntent)
  const [restChoice, setRestChoice] = useState<number | null>(null)
  const [restKind, setRestKind] = useState<RestPhase | null>(null)
  const durationMode = useRef<'focus' | 'rest'>('focus')
  const [draft, setDraft] = useState('')
  const remainingEdit = useRef<RemainingEdit | null>(null)
  const [message, setMessage] = useState('')
  const confirming = useRef<string | null>(null)
  const sceneBox = useRef<HTMLDivElement>(null)
  const voiceBox = useRef<HTMLDivElement>(null)
  const toolsButton = useRef<HTMLButtonElement>(null)
  const pendingPause = useRef<symbol | null>(null)
  const toolsSession = useRef<string | null>(null)
  const primaryRef = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const previousPanel = useRef<Panel>(null)

  const ready = view.status === 'ready'
  const paused = view.status === 'paused'
  const ended = ready ? result : null
  const focusResult = ended?.phase === 'focus' ? ended : null
  const restEnded = ended?.phase === 'rest' ? ended : null
  const preparingRest = ready && view.isBreak && !focusResult
  const readyFocus = ready && !view.isBreak && !focusResult
  const isRest = ready ? preparingRest : view.isBreak
  const restPhase: RestPhase = restKind ?? (view.phase === 'longBreak' ? 'longBreak' : 'shortBreak')
  const restMinutes = restChoice ?? (restPhase === 'longBreak' ? view.longBreakMinutes : view.shortBreakMinutes)
  const focusMinutes = choice.picked ?? view.nextFocusMinutes
  const restRange = { min: spec.timer.durationsMinutes.shortBreak.min, max: spec.timer.durationsMinutes.longBreak.max }
  const durationRange = durationMode.current === 'rest' ? restRange : view.focusMinutesRange
  const preparedMinutes = isRest ? restMinutes : focusMinutes
  const frame = companion.feedback.frame
  const requested = frame.placement === 'requested' ? frame.encouragement : null
  // A temporary editor or confirmation covers requested speech. The feedback owner keeps its
  // exact phrase until it is explicitly dismissed, so returning never draws another quote.
  const toolsAvailable = paused && toolsSession.current === view.sessionId
  const currentTask = task === 'tools' && !toolsAvailable ? null : task
  const panel = active ? (thoughts.open ? 'thought' : currentTask ?? (requested ? 'encouragement' : null)) : null
  useLayoutEffect(() => () => { pendingPause.current = null }, [active, view.sessionId])
  useLayoutEffect(() => {
    if (task === 'tools' && (!active || !toolsAvailable)) setTask(null)
  }, [task, active, toolsAvailable])
  const reading = panel === 'encouragement'
  const scene = panel && companion.scene?.allowBeats ? { ...companion.scene, allowBeats: false } : companion.scene
  const confirmExpired = task === 'end' && confirming.current !== view.sessionId
  useEffect(() => { onTaskChange?.((!!panel && panel !== 'status') || thoughts.open) }, [panel, thoughts.open, onTaskChange])
  useEffect(() => () => onTaskChange?.(false), [onTaskChange])

  useEffect(() => {
    if (!view.sessionId) return
    choice.clear()
    setRestKind(null)
    if (task === 'duration') setTask(null)
  }, [view.sessionId])
  useEffect(() => { setRestChoice(null); setRestKind(null) }, [view.shortBreakMinutes, view.longBreakMinutes])

  useLayoutEffect(() => {
    const returning = previousPanel.current !== panel && (!panel || panel === 'encouragement')
    if (active && previousPanel.current && returning && !(previousPanel.current === 'tools' && panel === 'encouragement')) {
      const prior = previousPanel.current === 'encouragement' ? toolsButton.current : opener.current
      const fallback = toolsButton.current
      const target = prior?.isConnected && !prior.matches(':disabled') && prior.getClientRects().length
        ? prior : fallback ?? primaryRef.current?.querySelector<HTMLButtonElement>('button')
      target?.focus({ preventScroll: true })
    }
    previousPanel.current = panel
  }, [active, panel])

  const show = (next: Exclude<Panel, null>, target: HTMLElement) => {
    pendingPause.current = null
    if (next === 'tools') toolsSession.current = view.sessionId
    if (next === 'remaining') {
      if (!view.adjustmentGuard || !canEdit || timerPending) return
      remainingEdit.current = {
        guard: view.adjustmentGuard,
        minutes: Math.max(1, Math.min(view.maxRemainingMinutes, Math.ceil(view.remainingMs / 60000))),
        isRest: view.isBreak,
      }
    }
    if (next !== 'thought' && thoughts.open) {
      if (thoughts.conflict) return
      thoughts.setOpen(false)
    }
    opener.current = target
    if (next !== 'encouragement' && !requested) companion.dismiss()
    if (next === 'thought') {
      setTask(null)
      thoughts.openNew()
      return
    }
    if (next === 'end') confirming.current = view.sessionId
    if (next === 'duration') {
      durationMode.current = isRest || !!focusResult ? 'rest' : 'focus'
      setDraft(String(durationMode.current === 'rest' ? restMinutes : focusMinutes))
    }
    if (next === 'encouragement') companion.request()
    setTask(next === 'encouragement' ? null : next)
  }
  const close = () => {
    if (panel === 'thought') thoughts.setOpen(false)
    if (panel === 'encouragement') companion.dismiss()
    setTask(null)
  }
  useFocusTaskBack(!!panel, close, panel ?? '')
  const readableLayout = useFocusLayout(sceneBox)
  useSceneFit(sceneBox, companion.sceneryEnabled)
  useLayoutEffect(() => {
    if (panel !== 'end' || !confirmExpired) return
    const element = document.querySelector<HTMLElement>('.fp-confirm')
    // Retire the old confirmation without stealing focus from another task or
    // navigation. A removed confirmation leaves focus on the document body.
    if (document.activeElement === document.body || element?.contains(document.activeElement)) {
      element?.querySelector<HTMLButtonElement>('.fp-confirm__cancel')?.focus({ preventScroll: true })
    }
  }, [panel, confirmExpired])

  // An undo button goes once it works, so a keyboard moves to the panel's close button first.
  const keepPanelFocus = (event: MouseEvent<HTMLElement>) => {
    if (event.detail === 0) event.currentTarget.closest('.focus-panel')?.querySelector<HTMLElement>('.focus-panel__header button')?.focus({ preventScroll: true })
  }
  // Keep the stored short/long phase for compatibility and cadence. The preparation UI
  // offers one rest ruler, and uses the existing longer range only when it needs it.
  const startRest = () => dispatch({ type: 'startBreak', phase: restMinutes > spec.timer.durationsMinutes.shortBreak.max ? 'longBreak' : restPhase, durationMinutes: restMinutes })
  const prepareMode = (mode: 'focus' | 'rest') => {
    if (!ready || !canEdit || timerPending) return
    if (mode === 'focus' && view.isBreak) { setRestChoice(restMinutes); setRestKind(restPhase) }
    close()
    dispatch({ type: 'prepare', phase: mode === 'focus' ? 'focus' : restPhase })
  }
  const toggle = async () => {
    if (paused) {
      setTask(null)
      if (requested) companion.dismiss()
      return dispatch({ type: 'resume' })
    }
    const attempt = Symbol()
    pendingPause.current = attempt
    const applied = await dispatch({ type: 'pause' })
    if (applied && pendingPause.current === attempt) {
      toolsSession.current = view.sessionId
      opener.current = primaryRef.current?.querySelector('button') ?? null
      setTask('tools')
    }
  }
  const edit = (id: string, target?: HTMLElement) => {
    if (target) opener.current = target
    setTask(null)
    if (!requested) companion.dismiss()
    thoughts.edit(id)
  }

  const identity = [view.sessionId ?? 'ready', view.phase, view.status, ended?.sessionId, preparingRest].join('/')
  const primary = !ready
    ? { label: paused ? (view.isBreak ? copy.resumeRest : copy.resumeFocus) : (view.isBreak ? copy.pauseRest : copy.pauseFocus), run: toggle }
    : focusResult ? { label: copy.startRest, run: startRest }
    : preparingRest ? { label: copy.startRest, run: startRest }
    : { label: copy.startFocus, run: () => dispatch({ type: 'startFocus', durationMinutes: focusMinutes }) }

  // A finished session reads as what was done (25 分钟), never as a timer waiting to start (25:00).
  const digits: ReactNode = focusResult
    ? <span key={focusResult.sessionId} className="fp-result">{formatElapsedParts(focusResult.elapsedMs).map(part =>
        <span key={part.unit}>{part.value}<span className="fp-unit">{part.unit}</span></span>)}</span>
    : ready ? formatClock((preparingRest ? restMinutes : focusMinutes) * 60000) : formatClock(view.remainingMs)
  const tone = focusResult ? 'done' : paused ? 'paused' : isRest ? 'rest' : 'focus'

  const duration = validateDurationDraft(draft, durationRange.min, durationRange.max)
  const pickerAvailable = active && ready && canEdit && !timerPending
  const clockEditable = (ready && !focusResult) || !ready
  const clockPanel = ready ? 'duration' : 'remaining'
  useEffect(() => { if (!pickerAvailable && task === 'duration') setTask(null) }, [task, pickerAvailable])

  // The companion's passing line steps aside while a local panel has the space.
  const passing = frame.placement !== 'requested' && !panel ? frame.encouragement : null
  const noteStatus = thoughts.status
  const pending = saveState === 'pending'
  const needsAttention = pending || noteStatus?.kind === 'error' || !!systemNoticeSummary || saveState === 'memory-only' || saveState === 'read-only'
  const chrome = useFocusChrome({ sessionKey: view.sessionId, running: view.status === 'running' && !timerPending, timings: spec.focusChrome,
    // A mark's undo lasts all session and waits in the card. Only its short confirmation holds it.
    held: !active || readableLayout || !!panel || needsAttention || !!noteStatus })
  const spoken = !chrome.away ? passing : null
  useEffect(() => {
    if (chrome.away && passing) companion.dismiss()
  }, [chrome.away, passing, companion.dismiss])
  const focusPrimaryOnReturn = useRef(false)
  useLayoutEffect(() => {
    if (chrome.away || !focusPrimaryOnReturn.current) return
    focusPrimaryOnReturn.current = false
    primaryRef.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [chrome.away])
  const awayAttrs = chrome.away ? { inert: '' } : {}
  const noteText = pending ? copy.pending : noteStatus?.text ?? (saveState === 'memory-only' ? copy.memoryOnly : saveState === 'read-only' ? '当前只读' : systemNoticeSummary ?? '')
  const timerSummary = ready ? focusResult ? `${copy.focusElapsed} ${formatMinutes(focusResult.elapsedMs)}` : preparingRest ? `准备休息 · ${restMinutes} 分钟` : `准备专注 · ${focusMinutes} 分钟`
    : `${PHASE_LABELS[view.phase]} · ${paused ? copy.paused : copy.running} · 剩余 ${formatClock(view.remainingMs)}`
  const focusTarget = view.totalMs % 60000 === 0 ? copy.target(view.totalMs / 60000) : `目标 ${formatClock(view.totalMs)}`
  const statusLine = focusResult
    ? `${copy.focusElapsed} ${formatMinutes(focusResult.elapsedMs)} · ${focusResult.saved ? copy.savedRecord : copy.unsavedRecord}`
    : preparingRest ? '准备休息'
    : ready ? null
    : `${PHASE_LABELS[view.phase]} · ${paused ? copy.paused : copy.running}${view.isBreak ? '' : ` · ${focusTarget}`}`

  const setting = companion.sceneryEnabled ? sceneSettingFor(scene?.id) : 'plain'
  const light = useSceneLight(setting === 'plain' ? null : setting, view.night)


  const noteRow = (
    <div key="note" className="fp-note" aria-label="想法与保存状态" data-status-actions
          hidden={!noteText && !thoughts.hasDraft && !thoughts.latestMarkerId && !thoughts.undo && !needsAttention}>
          <span className="fp-note__text">{noteText}</span>
          {thoughts.hasDraft && <button type="button" className="text-action" onClick={event => {
            opener.current = event.currentTarget
            if (!requested) companion.dismiss()
            setTask(null)
            thoughts.openNew()
          }}>{copy.resumeDraft}</button>}
          {thoughts.latestMarkerId && <button type="button" className="text-action" disabled={!canEdit}
            onClick={event => edit(thoughts.latestMarkerId!, event.currentTarget)}>{copy.supplement}</button>}
          {thoughts.undo && <button type="button" className="text-action" disabled={!canEdit} onClick={event => {
            const undo = thoughts.undo!
            undo.run()
            // The restore button goes once it works; keep keyboard focus on the tool it came from.
            if (undo.removesItself && event.detail === 0) (toolsButton.current ?? primaryRef.current?.querySelector('button'))?.focus()
          }}>{thoughts.undo.label}</button>}
          {needsAttention && <button type="button" className="text-action"
            aria-label={copy.statusDetails} onClick={event => show('status', event.currentTarget)}>详情</button>}
        </div>
  )
  const voiceRow = <div key="voice" ref={voiceBox} className="fp-voice-slot" />
  const statusRow = (
    <div key="status" className="fp-status" data-running={!ready}>
          {readyFocus && restEnded && <span>{copy.restElapsed} {formatMinutes(restEnded.elapsedMs)}</span>}
          {!readyFocus && <span>{statusLine}{!ready && !view.isBreak && view.step && <span className="fp-current-step" title={view.step}> · {copy.stepPrefix}{view.step}</span>}</span>}
          {focusResult && <button type="button" className="fp-rest-duration" disabled={!canEdit || timerPending}
            aria-label={`调整休息时长，当前 ${restMinutes} 分钟`} aria-haspopup="dialog" aria-expanded={panel === 'duration'}
            onClick={event => show('duration', event.currentTarget)}>
            休息 {panel === 'duration' && duration.ok ? duration.minutes : restMinutes} 分钟
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m5 15-1 5 5-1L20 8l-4-4zM14 6l4 4"/></svg>
          </button>}
        </div>
  )
  const controlsRow = (
    <div key="controls" className="fp-controls" role="group" aria-label="计时控制">
          <div className="fp-primary" ref={primaryRef}>
            <TimerActionButton identity={ready ? identity + '/' + focusMinutes + '/' + restMinutes : identity} primary disabled={!canEdit} busy={timerPending} onActivate={primary.run}>
              {timerPending ? '正在处理…' : primary.label}</TimerActionButton>
          </div>
          <div className="fp-control-secondary">
            {focusResult ? <TimerActionButton identity={identity + 'prepareFocus'} className="pill pill--soft" disabled={!canEdit} busy={timerPending}
              onActivate={() => dispatch({ type: 'prepare', phase: 'focus' })}>{copy.prepareFocus}</TimerActionButton>
              : !ready ? view.isBreak
                ? <TimerActionButton identity={identity + 'end'} className="pill pill--soft" disabled={!canEdit} busy={timerPending} onActivate={() => dispatch({ type: 'end' })}>{copy.endRest}</TimerActionButton>
                : <button type="button" className="pill pill--soft" disabled={!canEdit} aria-disabled={timerPending}
                  onClick={event => { if (!timerPending) show('end', event.currentTarget) }}>{uiText('UI05')}</button>
              : <span className="fp-end-placeholder" aria-hidden="true" />}
          </div>
        </div>
  )
  return (
    <section className="screen home" style={light ? { '--sky': light.sky, '--floor': light.floor } as CSSProperties : undefined} data-tone={tone} data-setting={setting} data-sky-ink={light?.skyInk ?? 'default'} data-panel={panel ?? ''} data-ready-focus={readyFocus} data-chrome={chrome.away ? 'away' : 'shown'} data-arriving={chrome.arriving} aria-label="专注计时">
      {/* While the card is away, a tap on the room brings it back. A pat on the companion stays a pat. */}
      <div ref={sceneBox} className="fp-scene" data-setting={setting} data-chrome={chrome.away ? 'away' : 'shown'}
        onClick={event => { if (chrome.away && !(event.target as Element).closest('[data-touch-kind], [data-scene-book-trigger]')) chrome.callOut() }}>
        <div className="fp-top" {...awayAttrs}>
          <h1 className="sr-only">专注计时</h1>
          <div className="fp-modes" role="group" aria-label="计时模式">
            <button type="button" aria-pressed={!isRest} disabled={!canEdit || timerPending || (!ready && isRest)} onClick={() => prepareMode('focus')}>专注</button>
            <button type="button" aria-pressed={isRest} disabled={!canEdit || timerPending || (!ready && !isRest)} onClick={() => prepareMode('rest')}>休息</button>
          </div>
          {paused && <button ref={toolsButton} type="button" className="pill pill--glass fp-tools-opener"
            aria-label="专注工具" aria-haspopup="dialog" aria-expanded={panel === 'tools'} aria-controls={panel === 'tools' ? 'focus-pause-tools' : undefined}
            onClick={event => { if (panel === 'tools') close(); else show('tools', event.currentTarget) }}>专注工具</button>}
          <button type="button" className="pill pill--glass pill--icon" onClick={onSettings} aria-label="设置">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M5 4v16M12 4v16M19 4v16"/><path d="M2 8h6M9 15h6M16 9h6" strokeWidth="3.4"/></svg>
          </button>
        </div>
        <div className="fp-speech-reserve" aria-hidden="true" />
        {reading && requested && <EncouragementReader quote={requested} canEdit={canEdit} readable={readableLayout}
          voiceRef={voiceBox} {...(favorites ? { favorites } : {})} onNext={companion.next} onChoose={companion.request} onClose={close} />}
        {spoken && <ShortCompanionMessage voiceRef={voiceBox} text={spoken.text} onRead={target => { setMessage(spoken.text); show('message', target) }} />}
        <div className="fp-art">
          <SceneRecordBook place={companion.sceneryEnabled ? scene?.id ?? 'ready' : 'plain'} active={active && (!panel || panel === 'tools')} onOpen={onOpenRecords} />
          <CompanionFeedback feedback={companion.feedback} reducedMotion={reducedMotion} renderCharacter={(presentation, keyboardPat) =>
              <BlueCompanion presentation={presentation} keyboardPat={keyboardPat} cueId={companion.cue?.id} scene={scene}
                panelOpen={!!panel} sceneryEnabled={companion.sceneryEnabled} night={view.night}
                focusTime={!ready && !view.isBreak ? { elapsedMs: view.totalMs - view.remainingMs, totalMs: view.initialDurationMs } : undefined} />} />
        </div>
        <span aria-hidden="true" className="fp-clock-phase">{focusResult ? copy.focusEndedTitle : ready ? (isRest ? '准备休息' : copy.prepareFocus) : paused ? copy.paused : isRest ? '休息中' : '专注中'}{!ready && !view.isBreak && ` · ${focusTarget}`}</span>
        <p className="fp-digits" {...(ready ? {} : { role: 'timer', 'aria-label': `${PHASE_LABELS[view.phase]}还剩${spokenClock(view.remainingMs)}` })}>
          {clockEditable ? <button key={view.sessionId ?? 'preparation'} type="button" className="fp-clock-trigger"
            aria-label={ready ? `调整${isRest ? '休息' : '专注'}时长，当前 ${preparedMinutes} 分钟` : `${copy.remainingTitle(isRest)}，还剩 ${spokenClock(view.remainingMs)}`}
            disabled={!active || !canEdit || timerPending} tabIndex={panel === clockPanel ? -1 : undefined} aria-haspopup="dialog" aria-expanded={panel === clockPanel}
            onClick={event => { event.stopPropagation(); if (panel !== clockPanel) show(clockPanel, event.currentTarget) }}>
              {panel === 'duration' && duration.ok ? formatClock(duration.minutes * 60000) : digits}
              {panel !== clockPanel && <svg className="fp-clock-edit" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 15-1 5 5-1L20 8l-4-4zM14 6l4 4"/></svg>}</button> : digits}
        </p>
        {!readableLayout && !ready && !view.isBreak && view.step && <div className="fp-step">
          <p aria-hidden="true" className="fp-step__current" title={view.step}>{copy.stepPrefix}{view.step}</p>
        </div>}
        {panel === 'duration' && pickerAvailable && <FocusPanel title={durationMode.current === 'rest' ? '调整休息时长' : titles.duration} anchor={opener.current} presentation="ruler"
          onClose={close} closeLabel={copy.cancel}>
          <DurationRuler compact label={`${durationMode.current === 'rest' ? '休息' : '专注'}时长刻度尺`} draft={draft}
            minutes={durationMode.current === 'rest' ? restMinutes : focusMinutes} {...durationRange}
            onChange={setDraft} onApply={value => { if (durationMode.current === 'rest') setRestChoice(value); else choice.pick(value); close() }} />
          {pending && <p className="fp-hint fp-hint--error">{copy.pending}
            <button type="button" className="text-action" onClick={() => dispatch({ type: 'retrySave' })}>{copy.retry}</button></p>}
        </FocusPanel>}
        {panel === 'remaining' && remainingEdit.current && <RemainingTimeEditor opened={remainingEdit.current}
          view={view} anchor={sceneBox.current?.querySelector('.fp-digits') ?? null} canEdit={canEdit} onClose={close} dispatch={dispatch} />}
        {panel && panel !== 'tools' && panel !== 'duration' && panel !== 'remaining' && panel !== 'encouragement' && panel !== 'end' && <FocusPanel key={panel} title={titles[panel]} onClose={close}
          {...(panel === 'thought' ? { presentation: 'note' as const, anchor: primaryRef.current, quietTitle: true } : { timerSummary })}
          closeLabel={panel === 'thought' ? '收起记录，保留草稿' : !ready && !view.isBreak ? uiText(view.step ? 'UI16' : 'UI17') : '返回'}>
          {panel === 'message' && <p className="fp-full-message" tabIndex={-1} data-initial-focus>{message}</p>}
          {panel === 'thoughts' && <ul className="fp-session-list">{linkedThoughts.map((note, index) => <li key={note.id} data-thought-id={note.id}>
            <p>{note.text || `标记 ${index + 1}`}{thoughts.pendingIds.has(note.id) && <span> · 更改待确认</span>}</p>
            <button type="button" className="pill pill--soft" disabled={!canEdit || thoughts.pendingIds.has(note.id)} onClick={event => edit(note.id, event.currentTarget)}>
              {note.text ? copy.edit : copy.supplement}</button>
          </li>)}</ul>}
          {panel === 'thought' && <ThoughtPanel compact thoughts={thoughts} canEdit={canEdit} onReview={() => {
            if (thoughts.conflict) return
            close()
            onOpenRecords()
          }} />}
          {panel === 'status' && <div className="fp-save-details" data-status-actions>
            <p tabIndex={-1} data-initial-focus>{pending ? copy.pending : noteStatus?.text ?? (saveState === 'memory-only' ? '本次更改仅保留在当前页面，关闭后可能丢失。' : saveState === 'read-only' ? '当前数据暂时无法写入。' : '当前没有待处理的保存问题。')}</p>
            {thoughts.latestMarkerId && <button type="button" className="pill pill--soft" disabled={!canEdit}
              onClick={event => edit(thoughts.latestMarkerId!, event.currentTarget)}>{copy.supplement}</button>}
            {thoughts.undo && thoughts.latestMarkerId && <button type="button" className="pill pill--soft" disabled={!canEdit} onClick={event => { keepPanelFocus(event); thoughts.undo!.run() }}>{thoughts.undo.label}</button>}
            {thoughts.undos.map(undo => <button key={undo.id} type="button" className="pill pill--soft"
              disabled={!canEdit || thoughts.pendingIds.has(undo.id)} onClick={event => { keepPanelFocus(event); undo.run() }}>{undo.label}</button>)}
            {systemNotices}
          </div>}
          {pending && <p className="fp-hint fp-hint--error">{copy.pending}
            <button type="button" className="text-action" onClick={() => dispatch({ type: 'retrySave' })}>{copy.retry}</button></p>}
        </FocusPanel>}
      </div>

      {panel === 'tools' && <PauseTools anchor={primaryRef.current}
        requested={!!requested} canEdit={canEdit} count={linkedThoughts.length} onClose={close}
        onAsk={target => {
          if (requested) { companion.dismiss(); setTask(null) }
          else show('encouragement', target)
        }}
        onMark={() => { thoughts.mark(); setTask(null) }}
        onWrite={target => show('thought', target)} onRead={target => show('thoughts', target)} />}
      {panel === 'end' && <ConfirmPopover title={titles.end} anchor={opener.current} cancelLabel={copy.cancelEnd} summary={timerSummary}
        readout={sceneBox.current?.querySelector('.fp-digits') ?? null} onCancel={close}>
        <p data-initial-focus tabIndex={-1}>{confirmExpired ? copy.endExpired : copy.endExplanation}</p>
        {!confirmExpired && <TimerActionButton identity={identity + 'confirm'} className="pill fp-confirm__action" disabled={!canEdit} busy={timerPending}
          onActivate={() => { if (confirming.current === view.sessionId) dispatch({ type: 'end' }); close() }}>{copy.confirmEnd}</TimerActionButton>}
        {pending && <p className="fp-hint fp-hint--error">{copy.pending}
          <button type="button" className="text-action" onClick={() => dispatch({ type: 'retrySave' })}>{copy.retry}</button></p>}
      </ConfirmPopover>}
      <div className="fp-plate" data-panel={panel ?? ''} data-attention={needsAttention} {...awayAttrs}>
        {readableLayout ? [statusRow, controlsRow, noteRow, voiceRow] : [noteRow, voiceRow, statusRow, controlsRow]}

      </div>
      {chrome.away && <>
        {view.handleHint && <p className="fp-handle-hint">{copy.handleHint}</p>}
        <button type="button" className="fp-handle" aria-label={copy.showControls}
          onClick={event => { focusPrimaryOnReturn.current = event.detail === 0; chrome.callOut() }} />
      </>}
    </section>
  )
}
