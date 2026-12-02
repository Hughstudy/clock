import { describe, expect, it } from 'vitest'
import { feedbackCatalog } from '../data/encouragement'
import { spec } from '../data/spec'
import { applyAction, type AppAction } from './app'
import { companionPresentation } from './companion'
import { createFeedbackHost, feedbackContext, feedbackFromTransition, interactWithFeedback, updateFeedbackHost, type AppFeedbackEvent, type FeedbackHostInput } from './feedback-host'
import { companionSceneOf } from './presentation'
import { createSnapshot } from './snapshot'
import type { AppSnapshot } from './types'

const T0 = 1_800_000_000_000
function commit(before: AppSnapshot, action: AppAction, now = T0, saved = true, origin: AppFeedbackEvent['origin'] = 'user', operationId = `${action.type}:${now}`) {
  const transition = applyAction(before, action, { now, dateKeyOf: () => '2026-10-29' }, spec)
  const snapshot = { ...transition.snapshot, revision: before.revision + (transition.changed ? 1 : 0) }
  const event = feedbackFromTransition(before, { ...transition, snapshot }, action, { id: operationId, atMs: now, origin }, saved)
  return { snapshot, event }
}
function input(snapshot: AppSnapshot, event: AppFeedbackEvent | null = null, persistence: FeedbackHostInput['persistence'] = 'saved'): FeedbackHostInput {
  return { snapshot, event, persistence, active: true, nodeEncouragement: true }
}
function render(i: FeedbackHostInput) {
  return updateFeedbackHost(createFeedbackHost(i, feedbackCatalog), i, feedbackCatalog)
}
const start = (snapshot = createSnapshot(spec)) => commit(snapshot, { type: 'start', sessionId: 'session', timeZone: 'Asia/Singapore', durationMinutes: 5 })

describe('committed companion event mapping', () => {
  it('maps only real starts and pause/resume changes; stale actions cannot replay cues', () => {
    const running = start()
    expect(running.event.kind).toBe('focus-started')
    const duplicate = commit(running.snapshot, { type: 'start', sessionId: 'other', timeZone: 'Asia/Singapore' }, T0 + 1)
    expect(duplicate.event.kind).toBe('reconcile')
    const paused = commit(running.snapshot, { type: 'pause', sessionId: 'session' }, T0 + 1000)
    expect(paused.event.kind).toBe('paused')
    const stale = commit(paused.snapshot, { type: 'resume', sessionId: 'old-session' }, T0 + 2000)
    expect(stale.event.kind).toBe('reconcile')
    const resumed = commit(paused.snapshot, { type: 'resume', sessionId: 'session' }, T0 + 2000)
    expect(resumed.event.kind).toBe('resumed')
  })

  it.each([0, 1000, 300_000])('treats a %s ms ending with the same friendly settled presentation', (elapsedMs) => {
    const running = start()
    const ended = commit(running.snapshot, { type: 'end', sessionId: 'session' }, T0 + elapsedMs)
    const i = input(ended.snapshot, ended.event)
    expect(ended.event).toMatchObject({ kind: 'focus-ended', elapsedMs })
    expect(feedbackContext(i.snapshot, i.persistence, i.event).participationSaved).toBe(true)
    const frame = render(i).feedback.frame
    expect(frame.encouragement?.pool).toBe(elapsedMs === 0 ? 'ZER' : 'END')
    expect(companionPresentation(frame, { motionEnabled: true, reducedMotion: false })).toMatchObject({ stance: 'settled', cue: 'settle' })
  })

  it('uses the stored deadline and does not count paused time in ending feedback', () => {
    const running = start()
    const paused = commit(running.snapshot, { type: 'pause', sessionId: 'session' }, T0 + 1000)
    const ended = commit(paused.snapshot, { type: 'end', sessionId: 'session' }, T0 + 120_000)
    expect(ended.event).toMatchObject({ kind: 'focus-ended', elapsedMs: 1000, reason: 'manual' })
    const elapsed = commit(running.snapshot, { type: 'end', sessionId: 'session' }, T0 + 400_000)
    expect(elapsed.event).toMatchObject({ kind: 'focus-ended', elapsedMs: 300_000, reason: 'elapsed' })
  })

  it('maps freely started rest, pause, and skipped rest without focus rewards', () => {
    const rest = commit(createSnapshot(spec), { type: 'startBreak', sessionId: 'rest', timeZone: 'Asia/Singapore' })
    expect(rest.event.kind).toBe('break-started')
    const paused = commit(rest.snapshot, { type: 'pause', sessionId: 'rest' }, T0 + 1000)
    const pausedFrame = render(input(paused.snapshot, paused.event)).feedback.frame
    expect(pausedFrame.status.text).toBe('休息已暂停。')
    expect(pausedFrame.encouragement).toBeNull()
    const ended = commit(paused.snapshot, { type: 'skipBreak' }, T0 + 2000)
    expect(ended.event.kind).toBe('break-ended')
    expect(ended.snapshot.records).toHaveLength(0)
  })

  it('prioritizes the new phase when expiry and an explicit rest start occur together', () => {
    const running = start()
    const rest = commit(running.snapshot, { type: 'startBreak', sessionId: 'rest', timeZone: 'Asia/Singapore' }, T0 + 300_000)
    expect(rest.event).toMatchObject({ kind: 'break-started', sessionId: 'rest' })
    expect(rest.snapshot.records).toHaveLength(1)
  })

  it('does not emit success when an ending is only in memory', () => {
    const failed = commit(start().snapshot, { type: 'end', sessionId: 'session' }, T0 + 1000, false)
    expect(failed.event.kind).toBe('reconcile')
    const result = render(input(failed.snapshot, failed.event, 'pending')).feedback
    expect(result.frame.status.kind).toBe('error')
    expect(result.frame.encouragement).toBeNull()
    expect(companionPresentation(result.frame, { motionEnabled: true, reducedMotion: false }).cue).toBeNull()
  })
})

describe('feedback host lifecycle', () => {
  it('answers each rapidly restarted saved focus once without rotating for duplicate starts or ticks', () => {
    let snapshot = createSnapshot(spec)
    let host = render(input(snapshot))
    let previousPhrase: string | undefined
    for (let index = 0; index < 3; index++) {
      const sessionId = `focus-${index}`
      const now = T0 + index * 2000
      const action = { type: 'startFocus' as const, sessionId, timeZone: 'Asia/Singapore', durationMinutes: 5 }
      const started = commit(snapshot, action, now)
      const current = input(started.snapshot, started.event)
      host = updateFeedbackHost(host, current, feedbackCatalog, now)
      const phrase = host.feedback.frame.encouragement
      expect(phrase?.pool).toBe('STA')
      expect(phrase?.id).not.toBe(previousPhrase)
      expect(host.feedback.state.lastAutomaticAt).toBe(now)
      expect(started.snapshot.participations).toHaveLength(index + 1)
      expect(updateFeedbackHost(host, current, feedbackCatalog, now + 1)).toBe(host)
      previousPhrase = phrase?.id

      const duplicate = commit(started.snapshot, { ...action, sessionId: 'extra' }, now + 100)
      expect(duplicate.event.kind).toBe('reconcile')
      const unchanged = updateFeedbackHost(host, input(duplicate.snapshot, duplicate.event), feedbackCatalog, now + 100)
      expect(unchanged.feedback.frame.encouragement).toEqual(phrase)
      expect(unchanged.feedback.state.randomState).toBe(host.feedback.state.randomState)
      expect(unchanged.feedback.announcement).toBeNull()
      expect(duplicate.snapshot.timer.session?.id).toBe(sessionId)
      expect(duplicate.snapshot.participations).toHaveLength(index + 1)

      const ended = commit(duplicate.snapshot, { type: 'end', sessionId }, now + 1000)
      host = updateFeedbackHost(unchanged, input(ended.snapshot, ended.event), feedbackCatalog, now + 1000)
      expect(host.feedback.frame.encouragement).toBeNull()
      expect(ended.snapshot.records).toHaveLength(index + 1)
      snapshot = ended.snapshot
    }
  })

  it.each(['restore', 'sync'] as const)('suppresses start/end copy and announcements during %s', (origin) => {
    const running = start()
    const ended = commit(running.snapshot, { type: 'reconcile' }, T0 + 400_000, true, origin)
    const result = render(input(ended.snapshot, ended.event)).feedback
    expect(result.frame.encouragement).toBeNull()
    expect(result.announcement).toBeNull()
  })

  it('retains the same result across countdown renders and consumes an operation once', () => {
    const running = start()
    const i = input(running.snapshot, running.event)
    const first = render(i)
    expect(first.feedback.announcement).not.toBeNull()
    expect(updateFeedbackHost(first, { ...i }, feedbackCatalog)).toBe(first)
    expect(updateFeedbackHost(first, { ...i, snapshot: { ...i.snapshot } }, feedbackCatalog)).toBe(first)
  })

  it('cancels cues on navigation and does not replay them on return', () => {
    const running = start()
    const i = input(running.snapshot, running.event)
    const first = render(i)
    const hidden = updateFeedbackHost(first, { ...i, active: false }, feedbackCatalog)
    expect(hidden.feedback.announcement).toBeNull()
    const returned = updateFeedbackHost(hidden, i, feedbackCatalog)
    expect(returned.feedback.announcement).toBeNull()
    expect(returned.feedback.frame.encouragement).toBeNull()
  })

  it('consumes hidden expiry without replaying a celebration when focus is shown again', () => {
    const running = start()
    const first = render(input(running.snapshot, running.event))
    const ended = commit(running.snapshot, { type: 'reconcile' }, T0 + 300_000, true, 'expiry')
    const i = input(ended.snapshot, ended.event)
    const hidden = updateFeedbackHost(first, { ...i, active: false }, feedbackCatalog)
    expect(hidden.feedback.announcement).toBeNull()
    expect(hidden.feedback.frame.encouragement).toBeNull()
    expect(hidden.feedback.state.randomState).toBe(first.feedback.state.randomState)
    expect(updateFeedbackHost(hidden, i, feedbackCatalog).feedback.frame.encouragement).toBeNull()
    expect(updateFeedbackHost(hidden, i, feedbackCatalog).feedback.announcement).toBeNull()
  })

  it('clears an old cue immediately while saving, then ignores the old saved event', () => {
    const running = start()
    const i = input(running.snapshot, running.event)
    const first = render(i)
    const pending = updateFeedbackHost(first, { ...i, persistence: 'saving' }, feedbackCatalog)
    expect(pending.feedback.announcement).toBeNull()
    expect(pending.feedback.frame.encouragement).toBeNull()
    const resolved = updateFeedbackHost(pending, i, feedbackCatalog)
    expect(resolved.feedback.announcement).toBeNull()
    expect(resolved.feedback.frame.encouragement).toBeNull()
  })

  it('accepts the saved result of a failed operation once while keeping its original ID', () => {
    const snapshot = createSnapshot(spec)
    const failedEvent: AppFeedbackEvent = { kind: 'reconcile', id: 'retry-operation', atMs: T0, origin: 'user', generation: 0, revision: 0 }
    const failed = render(input(snapshot, failedEvent, 'pending'))
    const saved = commit(snapshot, { type: 'start', sessionId: 'session', timeZone: 'Asia/Singapore' }, T0 + 1000, true, 'user', failedEvent.id)
    const i = input(saved.snapshot, saved.event)
    const result = updateFeedbackHost(failed, i, feedbackCatalog)
    expect(result.feedback.frame.encouragement?.pool).toBe('STA')
    expect(updateFeedbackHost(result, i, feedbackCatalog)).toBe(result)
  })

  it('rejects a stale generation or revision event', () => {
    const running = start()
    for (const snapshot of [{ ...running.snapshot, datasetGeneration: 1 }, { ...running.snapshot, revision: 20 }]) {
      const result = render(input(snapshot, running.event)).feedback
      expect(result.frame.encouragement).toBeNull()
      expect(result.announcement).toBeNull()
    }
  })

  it('allows requested support alongside a real save error and closes without affecting records', () => {
    const running = start()
    const i = input(running.snapshot, running.event, 'pending')
    const initial = render(i)
    const request = { kind: 'encouragement-requested' as const, id: 'ask-1', atMs: T0, origin: 'user' as const }
    const support = interactWithFeedback(initial, i, request, feedbackCatalog)
    expect(support.feedback.frame.status.kind).toBe('error')
    expect(support.feedback.frame.encouragement?.pool).toBe('ASKG')
    expect(companionPresentation(support.feedback.frame, { reducedMotion: false, motionEnabled: true }).cue).toBeNull()
    const closed = interactWithFeedback(support, i, { ...request, kind: 'dismissed', id: 'close' }, feedbackCatalog)
    expect(closed.feedback.frame.encouragement).toBeNull()
    expect(closed.feedback.announcement).toBeNull()
    expect(i.snapshot).toEqual(running.snapshot)
  })

  it('keeps explicit encouragement available when node copy is disabled', () => {
    const running = start()
    const i = { ...input(running.snapshot, running.event), nodeEncouragement: false }
    const initial = render(i)
    expect(initial.feedback.frame.encouragement).toBeNull()
    const requested = interactWithFeedback(initial, i, { kind: 'encouragement-requested', id: 'ask', atMs: T0, origin: 'user' }, feedbackCatalog)
    expect(requested.feedback.frame.encouragement?.pool).toBe('ASKG')
  })

  it.each([0, 1, 1000])('keeps a fresh scene entrance and %s ms ending when node copy is disabled', elapsedMs => {
    const running = start()
    const i = { ...input(running.snapshot, running.event), nodeEncouragement: false }
    const first = render(i)
    expect(first.feedback.frame.encouragement).toBeNull()
    expect(first.cue).toMatchObject({ kind: 'begin', sessionId: 'session' })
    const ended = commit(running.snapshot, { type: 'end', sessionId: 'session' }, T0 + elapsedMs)
    const endingInput = { ...input(ended.snapshot, ended.event), nodeEncouragement: false }
    const settled = updateFeedbackHost(first, endingInput, feedbackCatalog)
    expect(settled.feedback.frame.encouragement).toBeNull()
    expect(settled.cue).toMatchObject({ kind: 'settle', sessionId: 'session' })
    expect(companionSceneOf(ended.snapshot, settled.cue, {
      completedProgress: 0, visible: true, persistence: 'saved', hasError: false,
    })?.ending).toEqual({ cueId: settled.cue!.id, tier: 'hello' })
    expect(updateFeedbackHost(settled, endingInput, feedbackCatalog)).toBe(settled)
    const hidden = updateFeedbackHost(settled, { ...endingInput, active: false }, feedbackCatalog)
    expect(hidden.cue).toBeNull()
    expect(updateFeedbackHost(hidden, endingInput, feedbackCatalog).cue).toBeNull()
    const noOp = commit(ended.snapshot, { type: 'end', sessionId: 'session' }, T0 + elapsedMs + 1)
    expect(render({ ...input(noOp.snapshot, noOp.event), nodeEncouragement: false }).cue).toBeNull()
    expect(render({ ...endingInput, snapshot: { ...ended.snapshot, revision: ended.snapshot.revision + 1 } }).cue).toBeNull()
  })

  it('keeps rest entrance and untiered ending when node copy is disabled', () => {
    const rest = commit(createSnapshot(spec), { type: 'startBreak', sessionId: 'rest', timeZone: 'Asia/Singapore' })
    const first = render({ ...input(rest.snapshot, rest.event), nodeEncouragement: false })
    expect(first.feedback.frame.encouragement).toBeNull()
    expect(first.cue).toMatchObject({ kind: 'rest', sessionId: 'rest' })
    const ended = commit(rest.snapshot, { type: 'end', sessionId: 'rest' }, T0)
    const settled = updateFeedbackHost(first, { ...input(ended.snapshot, ended.event), nodeEncouragement: false }, feedbackCatalog)
    expect(settled.cue).toMatchObject({ kind: 'settle', sessionId: 'rest' })
    expect(companionSceneOf(ended.snapshot, settled.cue, {
      completedProgress: 0, visible: true, persistence: 'saved', hasError: false,
    })?.ending).toEqual({ cueId: settled.cue!.id, tier: null })
  })
})


describe('ready-entry greeting', () => {
  it('starts the shared cooldown when a delayed save is presented, not when it was clicked', () => {
    const running = start()
    const i = input(running.snapshot, running.event)
    const first = updateFeedbackHost(createFeedbackHost(i, feedbackCatalog), i, feedbackCatalog, T0 + 5000)
    expect(first.feedback.state.lastAutomaticAt).toBe(T0 + 5000)
    const ended = commit(running.snapshot, { type: 'end', sessionId: 'session' }, T0 + 34_999)
    const next = updateFeedbackHost(first, input(ended.snapshot, ended.event), feedbackCatalog, T0 + 34_999)
    expect(next.feedback.frame.encouragement).toBeNull()
    expect(next.feedback.frame.status.text).toContain('34秒')
    expect(next.feedback.state.lastAutomaticAt).toBe(T0 + 5000)
  })

  it('greets once after initial ready-page recovery, without changing data or creating a cue', () => {
    const ended = commit(start().snapshot, { type: 'end', sessionId: 'session' }, T0 + 1000)
    const i = input(ended.snapshot)
    const before = structuredClone(i.snapshot)
    const initial = createFeedbackHost(i, feedbackCatalog, { seed: 42, enteredAtMs: T0 + 2000 })
    expect(initial.feedback.frame.encouragement).toBeNull()
    const saving = updateFeedbackHost(initial, { ...i, persistence: 'saving' }, feedbackCatalog, T0 + 2001)
    expect(saving.entryPending).toBe(true)
    expect(saving.feedback.state.randomState).toBe(initial.feedback.state.randomState)
    const recovered = commit(ended.snapshot, { type: 'reconcile' }, T0 + 2100, true, 'restore')
    const opened = input(recovered.snapshot, recovered.event)
    const first = updateFeedbackHost(saving, opened, feedbackCatalog, T0 + 2200)
    expect(first.feedback.frame.encouragement?.pool).toBe('RET')
    expect(first.feedback.state.lastAutomaticAt).toBe(T0 + 2200)
    expect(first.feedback.announcement).not.toBeNull()
    expect(first.entryPending).toBe(false)
    expect(first.cue).toBeNull()
    expect(updateFeedbackHost(first, opened, feedbackCatalog)).toBe(first)
    const hidden = updateFeedbackHost(first, { ...opened, active: false }, feedbackCatalog)
    const returned = updateFeedbackHost(hidden, opened, feedbackCatalog)
    expect(returned.feedback.frame.encouragement).toBeNull()
    expect(returned.feedback.announcement).toBeNull()
    expect(i.snapshot).toEqual(before)
  })

  it('cancels the opening opportunity when interrupted or recovery fails', () => {
    const ended = commit(start().snapshot, { type: 'end', sessionId: 'session' }, T0 + 1000)
    const i = input(ended.snapshot)
    const initial = createFeedbackHost(i, feedbackCatalog, { seed: 42, enteredAtMs: T0 + 2000 })
    const recovered = commit(ended.snapshot, { type: 'reconcile' }, T0 + 3000, true, 'restore')
    for (const change of [{ active: false }, { automaticVisible: false }, { persistence: 'pending' as const }]) {
      const interrupted = updateFeedbackHost(initial, { ...i, ...change }, feedbackCatalog)
      expect(interrupted.entryPending).toBe(false)
      expect(updateFeedbackHost(interrupted, input(recovered.snapshot, recovered.event), feedbackCatalog).feedback.frame.encouragement).toBeNull()
    }
    const asked = interactWithFeedback(initial, i, { kind: 'encouragement-requested', id: 'ask', atMs: T0 + 2100, origin: 'user' }, feedbackCatalog)
    expect(asked.entryPending).toBe(false)
    const after = updateFeedbackHost(asked, input(recovered.snapshot, recovered.event), feedbackCatalog)
    expect(after.feedback.frame.encouragement).toEqual(asked.feedback.frame.encouragement)
  })

  it('waits through overlapping startup recovery receipts and greets only after saving settles', () => {
    const ended = commit(start().snapshot, { type: 'end', sessionId: 'session' }, T0 + 1000)
    const i = input(ended.snapshot)
    const initial = createFeedbackHost(i, feedbackCatalog, { seed: 42, enteredAtMs: T0 + 2000 })
    const first = commit(ended.snapshot, { type: 'reconcile' }, T0 + 2100, true, 'restore')
    const busy = updateFeedbackHost(initial, input(first.snapshot, first.event, 'saving'), feedbackCatalog)
    expect(busy.entryPending).toBe(true)
    expect(busy.feedback.frame.encouragement).toBeNull()
    const last = commit(first.snapshot, { type: 'reconcile' }, T0 + 2200, true, 'restore')
    const opened = input(last.snapshot, last.event)
    const settled = updateFeedbackHost(busy, opened, feedbackCatalog)
    expect(settled.feedback.frame.encouragement?.pool).toBe('RET')
    expect(settled.entryPending).toBe(false)
    expect(updateFeedbackHost(settled, opened, feedbackCatalog)).toBe(settled)
  })

  it('keeps first use, result recovery, active sessions, hidden pages and errors quiet', () => {
    const running = start()
    const ended = commit(running.snapshot, { type: 'end', sessionId: 'session' }, T0 + 1000)
    const ready = input(ended.snapshot)
    for (const i of [input(createSnapshot(spec)), input(running.snapshot), { ...ready, active: false }, { ...ready, automaticVisible: false }, { ...ready, nodeEncouragement: false }, { ...ready, persistence: 'pending' as const }]) {
      expect(createFeedbackHost(i, feedbackCatalog, { seed: 10, enteredAtMs: T0 }).entryPending).toBe(false)
    }
    expect(createFeedbackHost(ready, feedbackCatalog, { seed: 10 }).entryPending).toBe(false)
  })

  it('does not consume a random phrase or cooldown while a local panel covers the surface', () => {
    const running = start()
    const initial = render(input(running.snapshot, running.event))
    const ended = commit(running.snapshot, { type: 'end', sessionId: 'session' }, T0 + 60_000)
    const i = { ...input(ended.snapshot, ended.event), automaticVisible: false }
    const covered = updateFeedbackHost(initial, i, feedbackCatalog)
    expect(covered.feedback.frame.encouragement).toBeNull()
    expect(covered.feedback.state.randomState).toBe(initial.feedback.state.randomState)
    expect(covered.feedback.state.lastAutomaticAt).toBe(initial.feedback.state.lastAutomaticAt)
    expect(updateFeedbackHost(covered, { ...i, automaticVisible: true }, feedbackCatalog).feedback.frame.encouragement).toBeNull()
  })
})

it('uses captured session duration and the actual enabled scene as copy facts', () => {
  const { snapshot, event } = start()
  const context = feedbackContext(snapshot, 'saved', event, 9)
  expect(context.localHour).toBe(9)
  expect(context.focusDurationMs).toBe(5 * 60_000)
  const revised = commit(snapshot, { type: 'adjustRemaining', sessionId: 'session', expectedTimingRevision: 0, remainingMinutes: 20 }, T0 + 60_000)
  expect(feedbackContext(revised.snapshot, 'saved', revised.event, 9).focusDurationMs).toBe(5 * 60_000)
  expect(context.focusDurationMs).not.toBe(snapshot.settings.durationsMinutes.focus * 60_000)
  expect(context.sceneId).toBe(snapshot.timer.session!.scene!.sceneId)
  expect(feedbackContext({ ...snapshot, settings: { ...snapshot.settings, sceneVarietyEnabled: false } }, 'saved', event, 9).sceneId).toBeUndefined()
  const ended = commit(snapshot, { type: 'end', sessionId: 'session' }, T0 + 1000)
  expect(feedbackContext(ended.snapshot, 'saved', ended.event, 10).focusDurationMs).toBeUndefined()
})

it('does not change an already shown phrase or draw when the local hour changes', () => {
  const { snapshot, event } = start()
  const morning = { ...input(snapshot, event), localHour: 9 }
  const first = render(morning)
  expect(updateFeedbackHost(first, { ...morning, localHour: 18 }, feedbackCatalog)).toBe(first)
})
