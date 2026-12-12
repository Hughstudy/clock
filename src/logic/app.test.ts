import { describe, expect, it } from 'vitest'
import { spec } from '../data/spec'
import { applyAction, expiredSessionResult, reconcile, resolveSessionResult, shouldChime, staleBreakSuggestion, standingFocusResult, type ActionContext, type AppAction, type SessionResult } from './app'
import { createSnapshot } from './snapshot'
import { remainingMs, sessionScheduleKey } from './timer'
import type { AppSnapshot } from './types'

const MIN = 60_000
const T0 = Date.UTC(2026, 9, 28, 9, 0, 0)
const utcKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const ctx = (now: number): ActionContext => ({ now, dateKeyOf: utcKey })

function run(snapshot: AppSnapshot, steps: [number, AppAction][]): AppSnapshot {
  return steps.reduce((s, [now, action]) => applyAction(s, action, ctx(now), spec).snapshot, snapshot)
}

/** Runs one focus session to completion starting at `now`; returns the snapshot after expiry. */
function completeFocus(s: AppSnapshot, now: number, id: string): AppSnapshot {
  const started = applyAction(s, { type: 'start', sessionId: id, timeZone: 'UTC' }, ctx(now), spec).snapshot
  const session = started.timer.session
  if (session?.status !== 'running') throw new Error('expected running session')
  return reconcile(started, ctx(session.deadline), spec).snapshot
}

describe('timer actions', () => {
  const edit = (remainingMinutes: number, expectedTimingRevision = 0, sessionId = 'a'): AppAction =>
    ({ type: 'adjustRemaining', sessionId, expectedTimingRevision, remainingMinutes })

  it('adjusts from the commit instant, retaining fractional elapsed work and one focus identity', () => {
    const started = run(createSnapshot(spec), [
      [T0, { type: 'startFocus', sessionId: 'a', durationMinutes: 22, step: 'read', timeZone: 'Asia/Tokyo' }],
      [T0 + MIN, { type: 'markThought', thoughtId: 't', timeZone: 'Asia/Tokyo' }],
    ])
    const now = T0 + 8 * MIN + 20_345
    const update = applyAction(started, edit(10), ctx(now), spec)
    expect(update).toMatchObject({ adjustment: 'applied', completion: null, ended: null, thought: null })
    const adjusted = update.snapshot
    expect(adjusted.timer.session).toMatchObject({ status: 'running', id: 'a', initialDurationMs: 22 * MIN,
      durationMs: 18 * MIN + 20_345, deadline: now + 10 * MIN, startedAt: T0, timeZone: 'Asia/Tokyo',
      step: 'read', scene: started.timer.session!.scene, timingRevision: 1 })
    expect(adjusted.thoughts).toBe(started.thoughts)
    expect(adjusted.participations).toBe(started.participations)
    expect(adjusted.scenes).toBe(started.scenes)
    expect(adjusted.lastFocusMinutes).toBe(22)
    expect(adjusted.settings).toBe(started.settings)
    expect(remainingMs(adjusted.timer, adjusted.settings, T0)).toBe(10 * MIN)
    const done = reconcile(adjusted, ctx(now + 10 * MIN), spec)
    expect(done.snapshot.records).toMatchObject([{ sessionId: 'a', elapsedMs: 18 * MIN + 20_345, targetMs: 18 * MIN + 20_345,
      initialDurationMs: 22 * MIN, endedAt: now + 10 * MIN, endReason: 'deadline' }])
    expect(done.snapshot.timer.completedFocusCount).toBe(1)
    expect(run(done.snapshot, [[now + 100 * MIN, edit(1)]])).toBe(done.snapshot)
  })

  it('keeps pauses and repeated edits in the original focus, protecting already invested work after a backwards clock change', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'startFocus', sessionId: 'a', timeZone: 'UTC' }],
      [T0 + 8 * MIN, { type: 'pause', sessionId: 'a' }],
      [T0 + 1_000 * MIN, edit(10, 1)], [T0 + 2_000 * MIN, edit(20, 2)],
    ])
    expect(s.timer.session).toMatchObject({ status: 'paused', durationMs: 28 * MIN, remainingMs: 20 * MIN, initialDurationMs: 25 * MIN })
    expect(reconcile(s, ctx(T0 + 3_000 * MIN), spec).changed).toBe(false)
    const resumed = run(s, [[T0 + 3_000 * MIN, {type: 'resume', sessionId:'a'}]])
    expect(remainingMs(resumed.timer, resumed.settings, T0)).toBe(20 * MIN)
    const ended = run(resumed, [[T0 + 3_001 * MIN, {type: 'end', sessionId:'a'}]])
    expect(ended.records).toMatchObject([{ initialDurationMs: 25 * MIN, targetMs: 28 * MIN, elapsedMs: 9 * MIN, endReason: 'manual' }])
    expect(ended.timer.completedFocusCount).toBe(0)
  })

  it('rejects stale editor revisions, IDs and generations; the original deadline wins over an editor left open', () => {
    const started = run(createSnapshot(spec), [[T0, {type:'startFocus', sessionId:'a', timeZone:'UTC'}]])
    const adjusted = run(started, [[T0, edit(25)]])
    const peer = run(started, [[T0, edit(5)]])
    for (const stale of [edit(25), edit(25, 1, 'elsewhere'), {...edit(25, 1), generation:1},
      {...edit(25, 1), expectedSchedule:sessionScheduleKey(peer.timer.session!)}]) {
      const rejected = applyAction(adjusted, stale, ctx(T0 + MIN), spec)
      expect(rejected.adjustment).toBe('stale')
      expect(rejected.snapshot).toBe(adjusted)
    }
    const resumed = run(adjusted, [[T0, {type:'pause'}], [T0, {type:'resume'}]])
    expect(applyAction(resumed, edit(1, 1), ctx(T0), spec).adjustment).toBe('stale')
    const expired = applyAction(resumed, edit(1, 3), ctx(T0 + 25 * MIN), spec)
    expect(expired.adjustment).toBe('stale')
    expect(expired.completion?.credited).toBe(true)
    expect(expired.snapshot.timer.session).toBeNull()
    expect(expired.snapshot.records).toHaveLength(1)
  })

  it.each(['focus', 'shortBreak', 'longBreak'] as const)('enforces the %s total cap at the time of application', phase => {
    const limit = spec.timer.durationsMinutes[phase].max
    const chosen = phase === 'focus' ? {type:'startFocus' as const} : {type:'startBreak' as const, phase}
    const started = run(createSnapshot(spec), [[T0, {...chosen, durationMinutes:limit, sessionId:'a', timeZone:'UTC'}]])
    for (const outside of [0, 1.5, NaN, limit]) {
      const rejected = applyAction(started, edit(outside), ctx(T0 + 1), spec)
      expect(rejected.adjustment).toBe('invalid')
      expect(rejected.snapshot).toBe(started)
    }
    expect(applyAction(started, edit(limit - 1), ctx(T0 + MIN), spec).adjustment).toBe('applied')
    expect(applyAction(started, edit(1), ctx(T0 + (limit - 1) * MIN + 1), spec).adjustment).toBe('invalid')
  })

  it('uses the recorded reason when a stale observer sees a shortened rest expire or an extended rest end manually', () => {
    const resting = run(createSnapshot(spec), [[T0, {type:'startBreak', phase:'shortBreak', sessionId:'a', timeZone:'UTC'}]])
    const expired = run(resting, [[T0 + MIN, edit(2)], [T0 + 3 * MIN, {type:'reconcile'}]])
    expect(expired.restMemories).toMatchObject([{sessionId:'a', initialDurationMs:5 * MIN, targetMs:3 * MIN,
      elapsedMs:3 * MIN, endReason:'deadline', phase:'shortBreak'}])
    expect(expiredSessionResult(resting.timer.session, expired)?.elapsedMs).toBe(3 * MIN)
    expect(expired.timer.completedFocusCount).toBe(0)
    expect(expired.participations).toHaveLength(0)
    const ended = run(resting, [[T0 + MIN, edit(8)], [T0 + 6 * MIN, {type:'end', sessionId:'a'}]])
    expect(ended.restMemories[0]).toMatchObject({targetMs:9 * MIN, elapsedMs:6 * MIN})
    expect(expiredSessionResult(resting.timer.session, ended)).toBeNull()
  })

  it('updates a provisional ending to the actual winning durable record and revokes unconfirmed badges', () => {
    const started = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'same', timeZone: 'UTC' }]])
    const early = run(started, [[T0 + 10_000, { type: 'end', sessionId: 'same' }]])
    const later = run(started, [[T0 + 20_000, { type: 'end', sessionId: 'same' }]])
    const result: SessionResult = { sessionId: 'same', phase: 'focus', elapsedMs: 10_000, saved: false }
    expect(resolveSessionResult(result, early, later)).toEqual({ ...result, elapsedMs: 20_000, saved: true })
    expect(resolveSessionResult({ ...result, saved: true }, early, null)).toEqual(result)
    expect(resolveSessionResult(null, early, early)).toBeNull()
  })

  it('reports a session that expired without this visit, but not one ended by hand', () => {
    const started = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    const session = started.timer.session!
    expect(expiredSessionResult(null, started)).toBeNull()
    expect(expiredSessionResult(session, started)).toBeNull()
    const expired = reconcile(started, ctx(T0 + session.durationMs + 1), spec).snapshot
    expect(expiredSessionResult(session, expired)).toEqual({ sessionId: 'a', phase: 'focus', elapsedMs: session.durationMs, saved: false })
    expect(expiredSessionResult(session, run(started, [[T0 + 10_000, { type: 'end', sessionId: 'a' }]]))).toBeNull()
  })

  it('retires an old break suggestion only on an opening settle, keeping the long-break count', () => {
    const done = completeFocus(createSnapshot(spec), T0, 'a')
    const deadline = done.records[0]!.endedAt
    const stale = spec.timer.restSuggestionStaleMs
    expect(done.timer.phase).toBe('shortBreak')
    expect(staleBreakSuggestion(done, deadline + stale, spec)).toBe(false)
    expect(staleBreakSuggestion(done, deadline + stale + 1, spec)).toBe(true)
    // An ordinary command never flips the phase under the person's hand.
    expect(run(done, [[deadline + stale + 1, { type: 'reconcile' }]]).timer.phase).toBe('shortBreak')
    const opened = run(done, [[deadline + stale + 1, { type: 'reconcile', opening: true }]])
    expect(opened.timer).toMatchObject({ phase: 'focus', session: null, completedFocusCount: done.timer.completedFocusCount })
    expect(run(done, [[deadline + MIN, { type: 'reconcile', opening: true }]]).timer.phase).toBe('shortBreak')
    // A session still stored as running when the page opens settles first, then retires its old break.
    const started = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'b', timeZone: 'UTC' }]])
    const running = started.timer.session
    if (running?.status !== 'running') throw new Error('expected running session')
    const late = run(started, [[running.deadline + stale + 1, { type: 'reconcile', opening: true }]])
    expect(late.records.map(r => [r.sessionId, r.endReason])).toEqual([['b', 'deadline']])
    expect(late.timer).toMatchObject({ phase: 'focus', session: null, completedFocusCount: 1 })
  })

  it('offers a standing result only for the deadline ending a waiting break still answers', () => {
    const done = completeFocus(createSnapshot(spec), T0, 'a')
    const deadline = done.records[0]!.endedAt
    const saved = new Set(['a'])
    expect(standingFocusResult(done, deadline + MIN, spec, saved)).toEqual({ sessionId: 'a', phase: 'focus', elapsedMs: done.records[0]!.elapsedMs, saved: true })
    expect(standingFocusResult(done, deadline + MIN, spec, new Set())).toMatchObject({ saved: false })
    expect(standingFocusResult(done, deadline + spec.timer.restSuggestionStaleMs + 1, spec, saved)).toBeNull()
    expect(standingFocusResult(run(done, [[deadline + MIN, { type: 'prepare', phase: 'focus', expectedPhase: 'shortBreak' }]]), deadline + 2 * MIN, spec, saved)).toBeNull()
    expect(standingFocusResult(run(done, [[deadline + MIN, { type: 'startBreak', sessionId: 'r', timeZone: 'UTC' }]]), deadline + 2 * MIN, spec, saved)).toBeNull()
    const manual = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'm', timeZone: 'UTC' }], [T0 + MIN, { type: 'end', sessionId: 'm' }]])
    expect(standingFocusResult(manual, T0 + 2 * MIN, spec, new Set(['m']))).toBeNull()
  })

  it.each(['shortBreak', 'longBreak'] as const)('keeps explicitly prepared %s after dismissing a result and reopening', phase => {
    const done = completeFocus(createSnapshot(spec), T0, 'a')
    const deadline = done.records[0]!.endedAt
    const prepared = run(done, [
      [deadline + MIN, { type: 'prepare', phase: 'focus', expectedPhase: 'shortBreak' }],
      [deadline + 2 * MIN, { type: 'prepare', phase, expectedPhase: 'focus' }],
    ])
    expect(prepared.restSuggestionSessionId).toBeNull()
    for (const now of [deadline + 3 * MIN, deadline + spec.timer.restSuggestionStaleMs + MIN]) {
      expect(standingFocusResult(prepared, now, spec, new Set(['a']))).toBeNull()
      expect(staleBreakSuggestion(prepared, now, spec)).toBe(false)
      const reopened = run(prepared, [[now, { type: 'reconcile', opening: true }]])
      expect(reopened.timer).toEqual({ ...done.timer, phase })
      expect(reopened.records).toEqual(done.records)
      expect(reopened.participations).toEqual(done.participations)
    }
  })

  it('clears the suggestion on an accepted same-mode preparation, but not a stale command', () => {
    const done = completeFocus(createSnapshot(spec), T0, 'a')
    const deadline = done.records[0]!.endedAt
    expect(done.restSuggestionSessionId).toBe('a')
    const stale = run(done, [[deadline + MIN, { type: 'prepare', phase: 'focus', expectedPhase: 'focus' }]])
    expect(stale).toBe(done)
    const prepared = run(done, [[deadline + MIN, { type: 'prepare', phase: 'shortBreak', expectedPhase: 'shortBreak' }]])
    expect(prepared.timer).toBe(done.timer)
    expect(prepared.restSuggestionSessionId).toBeNull()
    const result: SessionResult = { sessionId: 'a', phase: 'focus', elapsedMs: done.records[0]!.elapsedMs, saved: true }
    expect(resolveSessionResult(result, prepared, prepared)).toBeNull()
    expect(resolveSessionResult(result, done, done)).toEqual(result)
  })

  it('retires a suggestion on start or skip without changing prior credit', () => {
    const done = completeFocus(createSnapshot(spec), T0, 'a')
    const now = done.records[0]!.endedAt + MIN
    for (const action of [
      { type: 'startFocus', sessionId: 'next', timeZone: 'UTC' },
      { type: 'startBreak', sessionId: 'rest', timeZone: 'UTC' },
      { type: 'skipBreak', sessionId: null },
    ] satisfies AppAction[]) {
      const next = run(done, [[now, action]])
      expect(next.restSuggestionSessionId).toBeNull()
      expect(next.records).toEqual(done.records)
      expect(next.timer.completedFocusCount).toBe(done.timer.completedFocusCount)
    }
  })

  it('reports a rest that expired elsewhere, but not one ended early', () => {
    const resting = run(createSnapshot(spec), [[T0, { type: 'startBreak', phase: 'shortBreak', sessionId: 'r', timeZone: 'UTC' }]])
    const session = resting.timer.session!
    const expired = reconcile(resting, ctx(T0 + session.durationMs + 1), spec).snapshot
    expect(expiredSessionResult(session, expired)).toEqual({ sessionId: 'r', phase: 'rest', elapsedMs: session.durationMs, saved: false })
    expect(expiredSessionResult(session, run(resting, [[T0 + 10_000, { type: 'end', sessionId: 'r' }]]))).toBeNull()
  })
  it('saves both manual and natural rest endings once with the actual elapsed time and original civil date', () => {
    const start: AppAction = { type: 'startBreak', sessionId: 'zero', phase: 'shortBreak', timeZone: 'Pacific/Honolulu' }
    const first = run(createSnapshot(spec), [[T0, start], [T0, { type: 'skipBreak', sessionId: 'zero' }]])
    expect(first.restMemories).toMatchObject([{ sessionId: 'zero', elapsedMs: 0, endReason: 'manual', phase: 'shortBreak' }])
    expect(run(first, [[T0, start]])).toBe(first)
    const second = run(first, [[T0, { ...start, sessionId: 'long', phase: 'longBreak', durationMinutes: 1 }],
      [T0 + 1000, { type: 'pause' }], [T0 + 11_000, { type: 'resume' }]])
    const deadline = T0 + MIN + 10_000
    const after = applyAction(second, { type: 'end', sessionId: 'long' }, {
      now: deadline + 4 * MIN, dateKeyOf: (ms, zone) => {
        expect([ms, zone]).toEqual([deadline, 'Pacific/Honolulu'])
        return '2026-10-27'
      },
    }, spec)
    expect(after.snapshot.restMemories[1]).toEqual({ sessionId: 'long', elapsedMs: MIN, endedAt: deadline,
      phase: 'longBreak', endReason: 'deadline', dateKey: '2026-10-27', sceneId: second.timer.session!.scene!.sceneId })
    expect(after.snapshot.records).toEqual([])
    expect(after.snapshot.participations).toEqual([])
    expect(after.snapshot.timer.completedFocusCount).toBe(0)
    expect(after.completion?.credited).toBe(false)
    const stale = { ...after.snapshot, timer: second.timer }
    expect(reconcile(stale, ctx(deadline + MIN), spec).snapshot.restMemories).toEqual(after.snapshot.restMemories)
    expect(reconcile(stale, ctx(deadline + MIN), spec).snapshot.timer.session).toBeNull()
  })
  it('uses a paused legacy rest’s remaining time for its result without a scene or a focus record', () => {
    const s = createSnapshot(spec)
    const paused: AppSnapshot = { ...s, timer: { ...s.timer, phase: 'shortBreak',
      session: { id: 'legacy-rest', status: 'paused', durationMs: 5 * MIN, remainingMs: 4 * MIN, timeZone: 'UTC', startedAt: null, step: null } } }
    const ended = run(paused, [[T0, { type: 'end', sessionId: 'legacy-rest' }]])
    expect(ended.records).toEqual([])
    expect(ended.scenes.lastEnded).toBeNull()
    expect(ended.lastRestEnd).toEqual({ sessionId: 'legacy-rest', elapsedMs: MIN, endedAt: T0 })
    expect(ended.restMemories).toMatchObject([{ sessionId: 'legacy-rest', elapsedMs: MIN, sceneId: null, endReason: 'manual' }])
    expect(resolveSessionResult({sessionId:'legacy-rest', phase:'rest', elapsedMs:0, saved:false}, ended, ended))
      .toMatchObject({elapsedMs: MIN, saved:true})
  })
  it('uses the configured defaults', () => {
    const s = createSnapshot(spec)
    expect(s.settings.durationsMinutes).toEqual({ focus: 25, shortBreak: 5, longBreak: 15 })
    expect(remainingMs(s.timer, s.settings, T0)).toBe(25 * MIN)
  })

  it('captures the duration at start so settings changes only affect later sessions', () => {
    let s = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    s = run(s, [[T0 + MIN, { type: 'updateSettings', patch: { durationsMinutes: { focus: 50 } } }]])
    expect(s.timer.session).toMatchObject({ status: 'running', durationMs: 25 * MIN, deadline: T0 + 25 * MIN })
    expect(remainingMs(s.timer, s.settings, T0 + MIN)).toBe(24 * MIN)

    s = reconcile(s, ctx(T0 + 25 * MIN), spec).snapshot
    expect(s.records[0]?.elapsedMs).toBe(25 * MIN)
    s = run(s, [[T0 + 25 * MIN, { type: 'skipBreak' }]])
    expect(remainingMs(s.timer, s.settings, T0 + 26 * MIN)).toBe(50 * MIN)
  })

  it('excludes paused time from the countdown and from credit', () => {
    let s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }],
      [T0 + 10 * MIN, { type: 'pause' }],
    ])
    expect(s.timer.session).toMatchObject({ status: 'paused', remainingMs: 15 * MIN })
    // A paused session never expires, however long it waits.
    s = reconcile(s, ctx(T0 + 600 * MIN), spec).snapshot
    expect(s.timer.session?.status).toBe('paused')

    s = run(s, [[T0 + 600 * MIN, { type: 'resume' }]])
    expect(s.timer.session).toMatchObject({ status: 'running', deadline: T0 + 615 * MIN })
    s = reconcile(s, ctx(T0 + 615 * MIN), spec).snapshot
    expect(s.records).toMatchObject([
      { sessionId: 'a', endedAt: T0 + 615 * MIN, dateKey: utcKey(T0 + 615 * MIN), elapsedMs: 25 * MIN },
    ])
  })

  it('ignores start while a session exists, so a double tap keeps the first session', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }],
      [T0 + 1000, { type: 'start', sessionId: 'b', timeZone: 'UTC' }],
    ])
    expect(s.timer.session).toMatchObject({ id: 'a', deadline: T0 + 25 * MIN })
  })
})

describe('settings updates', () => {
  it('applies field patches to the latest settings so quick edits do not undo each other', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'updateSettings', patch: { durationsMinutes: { focus: 30 } } }],
      [T0, { type: 'updateSettings', patch: { durationsMinutes: { shortBreak: 6 } } }],
      [T0, { type: 'updateSettings', patch: { soundEnabled: false } }],
    ])
    expect(s.settings).toEqual({ durationsMinutes: { focus: 30, shortBreak: 6, longBreak: 15 }, soundEnabled: false, tideSoundEnabled: false, motionEnabled: true, encouragementEnabled: true, sceneVarietyEnabled: true })
  })

  it('ignores out-of-range values', () => {
    const s = run(createSnapshot(spec), [[T0, { type: 'updateSettings', patch: { durationsMinutes: { focus: 500, longBreak: 0 } } }]])
    expect(s.settings.durationsMinutes).toEqual({ focus: 25, shortBreak: 5, longBreak: 15 })
  })
})

describe('completion accounting', () => {
  it('credits an expired focus session exactly once and readies the break without starting it', () => {
    const started = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    const first = reconcile(started, ctx(T0 + 25 * MIN + 5), spec)
    expect(first.completion).toEqual({ sessionId: 'a', phase: 'focus', deadline: T0 + 25 * MIN, credited: true })
    expect(first.snapshot.timer).toEqual({ phase: 'shortBreak', session: null, completedFocusCount: 1 })

    const again = reconcile(first.snapshot, ctx(T0 + 26 * MIN), spec)
    expect(again.changed).toBe(false)
    expect(again.snapshot.records).toHaveLength(1)
  })

  it('does not credit a session id that is already recorded', () => {
    const started = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    const withRecord: AppSnapshot = {
      ...started,
      records: [{ sessionId: 'a', startedAt: T0, endedAt: T0 + 25 * MIN, dateKey: utcKey(T0), elapsedMs: 25 * MIN, targetMs: 25 * MIN, endReason: 'deadline', source: 'native', step: null }],
    }
    const result = reconcile(withRecord, ctx(T0 + 30 * MIN), spec)
    expect(result.completion).toBeNull()
    expect(result.snapshot.records).toHaveLength(1)
    expect(result.snapshot.timer.phase).toBe('shortBreak')
  })

  it('completes only one session after a long absence', () => {
    const started = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    const later = reconcile(started, ctx(T0 + 3 * 24 * 60 * MIN), spec).snapshot
    expect(later.records).toHaveLength(1)
    expect(later.timer).toEqual({ phase: 'shortBreak', session: null, completedFocusCount: 1 })
  })

  it('attributes the completion to the deadline date, not the reopening date', () => {
    const lateStart = Date.UTC(2026, 9, 28, 23, 50)
    const started = run(createSnapshot(spec), [[lateStart, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    const reopened = reconcile(started, ctx(Date.UTC(2026, 9, 31, 8, 0)), spec).snapshot
    expect(reopened.records[0]).toMatchObject({ endedAt: lateStart + 25 * MIN, dateKey: '2026-10-29' })
  })

  it('ending early records actual effort and keeps full-completion cadence', () => {
    let s = completeFocus(createSnapshot(spec), T0, 'a')
    s = run(s, [
      [T0 + 25 * MIN, { type: 'skipBreak' }],
      [T0 + 26 * MIN, { type: 'start', sessionId: 'b', timeZone: 'UTC' }],
      [T0 + 40 * MIN, { type: 'end' }],
    ])
    expect(s.records.map((r) => r.sessionId)).toEqual(['a', 'b'])
    expect(s.records[1]).toMatchObject({ elapsedMs: 14 * MIN, endReason: 'manual' })
    expect(s.timer).toEqual({ phase: 'focus', session: null, completedFocusCount: 1 })
  })

  it('ending after expiry keeps the full completion', () => {
    const started = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    const result = applyAction(started, { type: 'end' }, ctx(T0 + 25 * MIN), spec)
    expect(result.completion?.credited).toBe(true)
    expect(result.snapshot.records).toHaveLength(1)
    expect(result.snapshot.timer).toEqual({ phase: 'shortBreak', session: null, completedFocusCount: 1 })
  })

  it('pause after expiry completes the session instead of pausing it', () => {
    const started = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    const s = run(started, [[T0 + 30 * MIN, { type: 'pause' }]])
    expect(s.timer.session).toBeNull()
    expect(s.records).toHaveLength(1)
  })

  it('breaks earn no credit', () => {
    let s = completeFocus(createSnapshot(spec), T0, 'a')
    s = run(s, [[T0 + 25 * MIN, { type: 'start', sessionId: 'break', timeZone: 'UTC' }]])
    const result = reconcile(s, ctx(T0 + 30 * MIN), spec)
    expect(result.completion).toMatchObject({ phase: 'shortBreak', credited: false })
    expect(result.snapshot.records).toHaveLength(1)
    expect(result.snapshot.timer.phase).toBe('focus')
  })
})

describe('long-break cadence', () => {
  it('takes a long break after every fourth completed focus session', () => {
    let s = createSnapshot(spec)
    let now = T0
    const breaks: string[] = []
    for (let i = 1; i <= 8; i += 1) {
      s = completeFocus(s, now, `f${i}`)
      now += 25 * MIN
      breaks.push(s.timer.phase)
      const started = applyAction(s, { type: 'start', sessionId: `b${i}`, timeZone: 'UTC' }, ctx(now), spec).snapshot
      const session = started.timer.session
      expect(session?.durationMs).toBe((s.timer.phase === 'longBreak' ? 15 : 5) * MIN)
      now = session?.status === 'running' ? session.deadline : now
      s = reconcile(started, ctx(now), spec).snapshot
    }
    expect(breaks).toEqual([
      'shortBreak', 'shortBreak', 'shortBreak', 'longBreak',
      'shortBreak', 'shortBreak', 'shortBreak', 'longBreak',
    ])
  })

  it('keeps the cadence when breaks are skipped or sessions ended early', () => {
    let s = createSnapshot(spec)
    for (let i = 1; i <= 3; i += 1) {
      s = completeFocus(s, T0 + i * 60 * MIN, `f${i}`)
      s = run(s, [[T0 + i * 60 * MIN + 25 * MIN, { type: 'skipBreak' }]])
    }
    s = run(s, [
      [T0 + 300 * MIN, { type: 'start', sessionId: 'x', timeZone: 'UTC' }],
      [T0 + 301 * MIN, { type: 'end' }],
    ])
    s = completeFocus(s, T0 + 302 * MIN, 'f4')
    expect(s.timer.phase).toBe('longBreak')
  })
})

describe('time zones and clock changes', () => {
  // Stand-in for the adapter: Tokyo is UTC+9 all year.
  const zoned: ActionContext['dateKeyOf'] = (ms, tz) => utcKey(tz === 'Asia/Tokyo' ? ms + 9 * 60 * MIN : ms)

  it('dates a completion in the zone where the session started, even after travel', () => {
    const start = Date.UTC(2026, 9, 28, 14, 50) // 23:50 in Tokyo
    let s = applyAction(createSnapshot(spec), { type: 'start', sessionId: 'a', timeZone: 'Asia/Tokyo' }, { now: start, dateKeyOf: zoned }, spec).snapshot
    // Reopened later while the device reports another zone; the stored zone still decides.
    s = reconcile(s, { now: start + 60 * MIN, dateKeyOf: zoned }, spec).snapshot
    expect(s.records[0]?.dateKey).toBe('2026-10-29')
  })

  it('keeps the zone through pause and resume', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'a', timeZone: 'Asia/Tokyo' }],
      [T0 + MIN, { type: 'pause' }],
      [T0 + 2 * MIN, { type: 'resume' }],
    ])
    expect(s.timer.session?.timeZone).toBe('Asia/Tokyo')
  })

  it('never shows negative or over-long time when the device clock jumps', () => {
    const s = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }]])
    expect(remainingMs(s.timer, s.settings, T0 - 600 * MIN)).toBe(25 * MIN)
    expect(remainingMs(s.timer, s.settings, T0 + 600 * MIN)).toBe(0)
    const paused = run(s, [[T0 - 600 * MIN, { type: 'pause' }]])
    expect(paused.timer.session).toMatchObject({ status: 'paused', remainingMs: 25 * MIN })
  })
})

describe('shouldChime', () => {
  const completion = { sessionId: 'a', phase: 'focus' as const, deadline: T0, credited: true }
  it('chimes for a fresh completion when sound is on', () => {
    const fresh = createSnapshot(spec).settings
    expect(shouldChime(completion, T0, fresh, spec)).toBe(false)
    expect(shouldChime(completion, T0, { ...fresh, tideSoundEnabled: true }, spec)).toBe(false)
    const settings = { ...fresh, soundEnabled: true }
    expect(shouldChime(completion, T0 + 500, settings, spec)).toBe(true)
    expect(shouldChime(completion, T0 + spec.timer.completionSoundWindowMs + 1, settings, spec)).toBe(false)
    expect(shouldChime(completion, T0, { ...settings, soundEnabled: false }, spec)).toBe(false)
  })
})

describe('flexible focus and actual effort', () => {
  it.each([0, 1, 1000, 20_000])('records a manual ending after %s milliseconds, including zero', (elapsed) => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'short', timeZone: 'UTC', durationMinutes: 5 }],
      [T0 + elapsed, { type: 'end', sessionId: 'short' }],
      [T0 + elapsed, { type: 'end', sessionId: 'short' }],
    ])
    expect(s.records).toHaveLength(1)
    expect(s.records[0]).toMatchObject({ sessionId: 'short', elapsedMs: elapsed, targetMs: 5 * MIN, endReason: 'manual', startedAt: T0 })
    expect(s.participations).toHaveLength(1)
    expect(s.timer.completedFocusCount).toBe(0)
    expect(s.timer.session).toBeNull()
    expect(s.settings.durationsMinutes.focus).toBe(25)
  })
  it('records 8 minutes + pause of 3 minutes + 2 minutes as 10 minutes', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }],
      [T0 + 8 * MIN, { type: 'pause', sessionId: 'a' }],
      [T0 + 11 * MIN, { type: 'resume', sessionId: 'a' }],
      [T0 + 13 * MIN, { type: 'end', sessionId: 'a' }],
    ])
    expect(s.records[0]?.elapsedMs).toBe(10 * MIN)
    expect(s.participations).toHaveLength(1)
    expect(s.timer.completedFocusCount).toBe(0)
  })
  it('keeps two 20-second endings as 40 seconds before formatting', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }],
      [T0 + 20_000, { type: 'end' }],
      [T0 + 30_000, { type: 'start', sessionId: 'b', timeZone: 'UTC' }],
      [T0 + 50_000, { type: 'end' }],
    ])
    expect(s.records.reduce((sum, r) => sum + r.elapsedMs, 0)).toBe(40_000)
    expect(s.participations).toHaveLength(2)
  })
  it.each([-1, 0, 0.5, 121, Number.NaN])('rejects invalid one-off duration %s without creating participation', (durationMinutes) => {
    const s = run(createSnapshot(spec), [[T0, { type: 'start', sessionId: 'a', timeZone: 'UTC', durationMinutes }]])
    expect(s.timer.session).toBeNull()
    expect(s.participations).toHaveLength(0)
  })
  it('offers rest without any full completion and never counts it as focus', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'startBreak', sessionId: 'rest', timeZone: 'UTC' }],
      [T0 + MIN, { type: 'end', sessionId: 'rest' }],
    ])
    expect(s.records).toEqual([])
    expect(s.participations).toEqual([])
    expect(s.timer).toEqual({ phase: 'focus', session: null, completedFocusCount: 0 })
  })
  it('ignores a stale end or pause aimed at a different session', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }],
      [T0 + 1000, { type: 'end', sessionId: 'a' }],
      [T0 + 2000, { type: 'start', sessionId: 'b', timeZone: 'UTC' }],
      [T0 + 3000, { type: 'end', sessionId: 'a' }],
      [T0 + 4000, { type: 'pause', sessionId: 'a' }],
    ])
    expect(s.timer.session).toMatchObject({ id: 'b', status: 'running' })
    expect(s.records.map((r) => r.sessionId)).toEqual(['a'])
  })
  it.each([-1, 0, 1])('settles an end %s milliseconds from the deadline exactly once', (offset) => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'a', timeZone: 'UTC', durationMinutes: 5 }],
      [T0 + 5 * MIN + offset, { type: 'end', sessionId: 'a' }],
      [T0 + 10 * MIN, { type: 'reconcile' }],
    ])
    expect(s.records).toHaveLength(1)
    expect(s.records[0]?.elapsedMs).toBe(5 * MIN + Math.min(offset, 0))
    expect(s.records[0]?.endReason).toBe(offset < 0 ? 'manual' : 'deadline')
    expect(s.timer.completedFocusCount).toBe(offset < 0 ? 0 : 1)
  })
  it('does not let a stale start button launch the next phase after expiry', () => {
    const s = run(createSnapshot(spec), [
      [T0, { type: 'start', sessionId: 'a', timeZone: 'UTC' }],
      [T0 + 26 * MIN, { type: 'start', sessionId: 'stale', timeZone: 'UTC', expectedPhase: 'focus' }],
    ])
    expect(s.timer.session).toBeNull()
    expect(s.records).toHaveLength(1)
  })
})
