import { describe, expect, it } from 'vitest'
import { spec } from '../data/spec'
import { createSnapshot, decodeSnapshot, encodeSnapshot, hasMissingRecords, mergeSnapshots, runMigrations, SNAPSHOT_VERSION, type Migration } from './snapshot'
import type { AppSnapshot, FocusRecord } from './types'

const ctx = { timeZone: 'Asia/Tokyo' }
const record = (sessionId: string, endedAt = 1000): FocusRecord => ({
  sessionId, endedAt, dateKey: '2026-10-28', elapsedMs: 1_500_000,
  targetMs: 1_500_000, startedAt: null, endReason: 'deadline', source: 'legacy', step: null,
})
function sample(): AppSnapshot {
  return { ...createSnapshot(spec), revision: 7, writer: 'tab-a',
    timer: { phase: 'focus', session: { status: 'paused', id: 's2', durationMs: 1_500_000, remainingMs: 600_000, timeZone: 'Europe/Berlin', startedAt: null, step: null }, completedFocusCount: 1 },
    records: [record('s1')], participations: [
      { sessionId: 's1', participatedAt: null, dateKey: '2026-10-28', source: 'legacy-completion' },
      { sessionId: 's2', participatedAt: null, dateKey: null, source: 'legacy-active' },
    ],
  }
}
/** A v3 snapshot as the previous app version wrote it. */
function v3(): Record<string, unknown> {
  const { lastFocusMinutes: _l, thoughts: _t, thoughtDraft: _d, ...rest } = sample()
  const { step: _s, ...session } = rest.timer.session!
  return { ...rest, version: 3, timer: { ...rest.timer, session }, records: rest.records.map(({ step: _, ...r }) => r) }
}
function legacy(version: number) {
  const { motionEnabled: _, encouragementEnabled: __, ...settings } = createSnapshot(spec).settings
  return { version, revision: 4, writer: 'old', settings,
    timer: { phase: 'focus', completedFocusCount: 1, session: { status: 'paused', id: 's2', durationMs: 1_500_000, remainingMs: 600_000, ...(version === 2 ? { timeZone: 'Europe/Berlin' } : {}) } },
    completions: [{ sessionId: 's1', completedAt: 5000, dateKey: '2026-10-28', focusMs: 1_500_000 }],
  }
}

describe('snapshot v12 and migration', () => {
  it('keeps waves off in earlier v12 data with chimes enabled and round-trips an explicit choice', () => {
    const current = sample()
    const { tideSoundEnabled: _, ...previous } = current.settings
    const old = { ...current, version: 12, settings: { ...previous, soundEnabled: true } }
    expect(decodeSnapshot(JSON.stringify(old), spec, ctx)).toEqual({
      kind: 'ok', snapshot: { ...current, settings: { ...old.settings, tideSoundEnabled: false } }, issues: [],
    })
    const optedIn = { ...current, settings: { ...current.settings, tideSoundEnabled: true } }
    expect(decodeSnapshot(encodeSnapshot(optedIn), spec, ctx)).toEqual({ kind: 'ok', snapshot: optedIn, issues: [] })
  })

  it('keeps v10 plans, elapsed work and the paused position verbatim, without inventing edits', () => {
    const current = sample()
    const previous = { ...current, version: 10 }
    expect(decodeSnapshot(encodeSnapshot(previous), spec, ctx)).toEqual({ kind: 'ok', snapshot: current, issues: [] })
  })

  it('round-trips adjusted running, paused and ended plans down to the millisecond', () => {
    const current = sample()
    const shared = { id:'adjusted', durationMs:1_100_345, initialDurationMs:1_500_000, timingRevision:3,
      timeZone:'Asia/Tokyo', startedAt:1234, step:'read' }
    for (const session of [
      { ...shared, status:'running' as const, deadline:2_000_000, runStartRemainingMs:600_000 },
      { ...shared, status:'paused' as const, remainingMs:599_000 },
    ]) {
      const adjusted: AppSnapshot = { ...current, timer:{ ...current.timer, session },
        records:[{ ...record('focus'), initialDurationMs:900_000 }],
        restMemories:[{ sessionId:'rest', endedAt:100_345, elapsedMs:100_345, targetMs:100_345, initialDurationMs:300_000,
          dateKey:'2026-10-28', phase:'shortBreak', endReason:'deadline', sceneId:null }] }
      expect(decodeSnapshot(encodeSnapshot(adjusted), spec, ctx)).toEqual({ kind:'ok', snapshot:adjusted, issues:[] })
    }
  })

  it('recovers the latest known legacy rest and only its matching scene, without assigning a date, kind or reason', () => {
    const before = sample()
    const lastRestEnd = { sessionId: 'rest', endedAt: 42, elapsedMs: 0 }
    const lastEnded = { ...lastRestEnd, phase: 'rest', scene: { sceneId: 'R2', ordinal: 12, selectionVersion: 2 } }
    for (const [art, expectedId] of [[lastEnded, 'R2'], [{ ...lastEnded, sessionId: 'other' }, null],
      [{ ...lastEnded, elapsedMs: 99 }, null], [null, null]] as const) {
      const raw = { ...before, version: 9, lastRestEnd, scenes: { ...before.scenes, lastEnded: art } }
      const decoded = decodeSnapshot(JSON.stringify(raw), spec, ctx)
      if (decoded.kind !== 'ok') throw Error(decoded.kind)
      expect(decoded.issues).toEqual([])
      expect(decoded.snapshot.restMemories).toEqual([{ ...lastRestEnd, sceneId: expectedId, dateKey: null, phase: null, endReason: null }])
      expect(decodeSnapshot(encodeSnapshot(decoded.snapshot), spec, ctx)).toEqual(decoded)
    }
  })
  it('protects the raw data when repairing an invalid rest or duplicate, and keeps readable facts without invalid artwork', () => {
    const memory = { sessionId: 'rest', elapsedMs: 100, endedAt: 1234, phase: 'shortBreak', endReason: 'manual', dateKey: '2026-10-28', sceneId: 'F3' }
    const invalid = [{ elapsedMs: -1 }, { elapsedMs: 0.5 }, { endedAt: 9e15 }, { elapsedMs: 0, endReason: 'deadline' }]
    const decoded = decodeSnapshot(JSON.stringify({ ...sample(), restMemories: [memory, memory,
      ...invalid.map((fields, i) => ({ ...memory, ...fields, sessionId: 'bad-' + i }))] }), spec, ctx)
    if (decoded.kind !== 'ok') throw Error(decoded.kind)
    expect(decoded.snapshot.restMemories).toEqual([{ ...memory, sceneId: null }])
    expect(decoded.issues).toEqual(['restMemories.sceneId', 'restMemories (5 unreadable)'])
  })
  it('accepts the epoch and rejects unrenderable dates in both legacy sources', () => {
    const before = sample()
    const ending = { sessionId: 'old-rest', elapsedMs: 0, endedAt: 0 }
    for (const endedAt of [0, 9e15]) {
      const lastRestEnd = { ...ending, endedAt }
      const lastEnded = { ...lastRestEnd, phase: 'rest', scene: { sceneId: 'R2', ordinal: 1, selectionVersion: 2 } }
      const decoded = decodeSnapshot(JSON.stringify({ ...before, version: 9, lastRestEnd, scenes: { ...before.scenes, lastEnded } }), spec, ctx)
      if (decoded.kind !== 'ok') throw Error(decoded.kind)
      expect(decoded.issues).toEqual(endedAt ? ['lastRestEnd', 'scenes.lastEnded'] : [])
      expect(decoded.snapshot.restMemories).toHaveLength(endedAt ? 0 : 1)
    }
  })
  it('round-trips without replacing valid fields', () => {
    const s = sample()
    expect(decodeSnapshot(encodeSnapshot(s), spec, ctx)).toEqual({ kind: 'ok', snapshot: s, issues: [] })
  })
  it('upgrades a v3 snapshot without new preferences, steps or thoughts and preserves its session/history', () => {
    const before = sample()
    const old = v3()
    const { motionEnabled: _, encouragementEnabled: __, ...oldSettings } = before.settings
    const decoded = decodeSnapshot(JSON.stringify({ ...old, settings: oldSettings }), spec, ctx)
    if (decoded.kind !== 'ok') throw Error(decoded.kind)
    expect(decoded.issues).toEqual([])
    expect({ ...decoded.snapshot, scenes: before.scenes, timer: before.timer }).toEqual(before)
    expect(decoded.snapshot.timer).toMatchObject(before.timer)
    expect(decoded.snapshot.timer.session?.scene).toMatchObject({ ordinal: 1, selectionVersion: 2 })
    expect(decoded.snapshot.scenes.unlocked).toEqual([])
    expect(decoded.snapshot.scenes.announced).toEqual([])
    const quiet = { ...before, settings: { ...before.settings, motionEnabled: false } }
    expect(decodeSnapshot(encodeSnapshot(quiet), spec, ctx)).toEqual({ kind: 'ok', snapshot: quiet, issues: [] })
  })
  it.each([1, 2])('migrates v%s totals, dates, IDs and paused state without inventing starts', (version) => {
    const decoded = decodeSnapshot(JSON.stringify(legacy(version)), spec, ctx)
    if (decoded.kind !== 'ok') throw Error(decoded.kind)
    expect(decoded.issues).toEqual([])
    expect(decoded.snapshot.version).toBe(SNAPSHOT_VERSION)
    expect(decoded.snapshot.records).toEqual([{ ...record('s1', 5000) }])
    expect(decoded.snapshot.participations).toEqual(sample().participations)
    expect(decoded.snapshot.timer.session).toMatchObject({ status: 'paused', remainingMs: 600_000, startedAt: null, timeZone: version === 1 ? 'Asia/Tokyo' : 'Europe/Berlin' })
    expect(decodeSnapshot(encodeSnapshot(decoded.snapshot), spec, ctx)).toEqual(decoded)
  })
  it('keeps valid legacy records and reports corrupt entries for raw-data protection', () => {
    const old = legacy(2)
    const decoded = decodeSnapshot(JSON.stringify({ ...old, completions: [...old.completions, old.completions[0], { sessionId: 'bad' }] }), spec, ctx)
    if (decoded.kind !== 'ok') throw Error(decoded.kind)
    expect(decoded.snapshot.records).toHaveLength(1)
    expect(decoded.snapshot.participations).toHaveLength(2)
    expect(decoded.issues).toContain('records (2 unreadable)')
  })
  it('accepts zero manual effort and rejects inconsistent full or negative records', () => {
    const s = sample()
    const zero = { ...record('zero'), elapsedMs: 0, endReason: 'manual' as const }
    const d = decodeSnapshot(encodeSnapshot({ ...s, records: [zero, { ...record('bad'), elapsedMs: -1 }, { ...record('incomplete'), elapsedMs: 10 }] }), spec, ctx)
    if (d.kind !== 'ok') throw Error(d.kind)
    expect(d.snapshot.records).toEqual([zero])
    expect(d.issues).toContain('records (2 unreadable)')
  })
  it('refuses unversioned/newer data and invalid generations', () => {
    expect(decodeSnapshot('{bad', spec, ctx).kind).toBe('unreadable')
    expect(decodeSnapshot('{}', spec, ctx).kind).toBe('unreadable')
    expect(decodeSnapshot('{"version":99}', spec, ctx)).toEqual({ kind: 'newer', version: 99 })
    expect(decodeSnapshot(JSON.stringify({ ...sample(), datasetGeneration: -1 }), spec, ctx).kind).toBe('unreadable')
  })
  it('repairs individual fields while preserving readable history', () => {
    const d = decodeSnapshot(JSON.stringify({ ...sample(), settings: { durationsMinutes: { focus: 0, shortBreak: 7, longBreak: 'x' }, soundEnabled: false }, timer: { phase: 'nap', session: {}, completedFocusCount: 3 } }), spec, ctx)
    if (d.kind !== 'ok') throw Error(d.kind)
    expect(d.snapshot.records).toEqual(sample().records)
    expect(d.snapshot.settings.durationsMinutes).toEqual({ focus: 25, shortBreak: 7, longBreak: 15 })
    expect(d.snapshot.timer).toEqual({ phase: 'focus', session: null, completedFocusCount: 3 })
    expect(d.issues).toEqual(['settings.durationsMinutes.focus', 'settings.durationsMinutes.longBreak', 'timer.phase', 'timer.session'])
  })
  it('chains migrations and detects missing steps', () => {
    const steps: Record<number, Migration> = {
      1: (old) => ({ ...old, version: 2, log: ['1→2'] }),
      2: (old) => ({ ...old, version: 3, log: [...(old.log as string[]), '2→3'] }),
    }
    expect(runMigrations({ version: 1 }, 1, 3, steps, ctx)).toEqual({ version: 3, log: ['1→2', '2→3'] })
    expect(runMigrations({ version: 1 }, 1, 4, steps, ctx)).toBeNull()
  })

  it.each(['shortBreak', 'longBreak'] as const)('migrates v8 %s without guessing whether it was chosen or suggested', phase => {
    const original = { ...sample(), timer: { phase, session: null, completedFocusCount: 1 } }
    const { restSuggestionSessionId: _, ...old } = original
    const decoded = decodeSnapshot(JSON.stringify({ ...old, version: 8 }), spec, ctx)
    expect(decoded).toEqual({ kind: 'ok', issues: [], snapshot: { ...original, restSuggestionSessionId: null } })
  })

  it('round-trips a pending suggestion and protects raw data when its identity is invalid', () => {
    const snapshot = { ...sample(), timer: { phase: 'shortBreak' as const, session: null, completedFocusCount: 1 }, restSuggestionSessionId: 's1' }
    expect(decodeSnapshot(encodeSnapshot(snapshot), spec, ctx)).toEqual({ kind: 'ok', snapshot, issues: [] })
    for (const broken of [
      { ...snapshot, restSuggestionSessionId: 'missing' },
      { ...snapshot, restSuggestionSessionId: 42 },
      { ...snapshot, records: [{ ...record('s1'), endReason: 'manual' }] },
      { ...snapshot, timer: sample().timer },
      { ...snapshot, timer: { ...snapshot.timer, phase: 'focus' } },
    ]) {
      const decoded = decodeSnapshot(JSON.stringify(broken), spec, ctx)
      if (decoded.kind !== 'ok') throw Error(decoded.kind)
      expect(decoded.snapshot.restSuggestionSessionId).toBeNull()
      expect(decoded.issues).toContain('restSuggestionSessionId')
    }
  })
})

describe('concurrent snapshots', () => {
  it('merges distinct rest memories across tabs and keeps one entry per session', () => {
    const base = sample()
    const rest = { sessionId: 'one', elapsedMs: 0, endedAt: 10, phase: null, endReason: null, dateKey: null, sceneId: null }
    const a = { ...base, restMemories: [rest] }
    const b = { ...base, revision: base.revision + 1, restMemories: [{ ...rest, sessionId: 'two', endedAt: 20 }] }
    const merged = mergeSnapshots(a, b)
    expect(merged.restMemories.map(r => r.sessionId).sort()).toEqual(['one', 'two'])
    expect(hasMissingRecords(b, a)).toBe(true)
    expect(hasMissingRecords(merged, a)).toBe(false)
    expect(mergeSnapshots(b, a)).toEqual(merged)
    expect(mergeSnapshots(merged, b)).toBe(merged)
  })
  it('uses the newer timer/settings, unions stable records, and deduplicates participation', () => {
    const a = { ...sample(), revision: 8, records: [record('s1'), record('s2', 3000)] }
    const b = { ...sample(), revision: 9, writer: 'b', records: [record('s1'), record('s4', 2000)] }
    const merged = mergeSnapshots(a, b)
    expect(merged.records.map((r) => r.sessionId)).toEqual(['s1', 's4', 's2'])
    expect(merged.participations).toHaveLength(2)
    expect(merged.timer.completedFocusCount).toBe(3)
    expect(mergeSnapshots(b, a)).toEqual(merged)
    expect(hasMissingRecords(b, a)).toBe(true)
    expect(hasMissingRecords(merged, a)).toBe(false)
  })
  it('heals a missing start participation even before the session ends', () => {
    const a = { ...sample(), participations: [] }
    expect(hasMissingRecords(a, sample())).toBe(true)
    expect(mergeSnapshots(a, sample()).participations).toHaveLength(2)
  })
  it('never unions older-generation records, timers or participation into a replacement', () => {
    const stale = { ...sample(), revision: 1000 }
    const cleared = { ...createSnapshot(spec), datasetGeneration: 1 }
    expect(mergeSnapshots(stale, cleared)).toEqual(cleared)
    expect(mergeSnapshots(cleared, stale)).toEqual(cleared)
    expect(hasMissingRecords(cleared, stale)).toBe(false)
  })
  it('breaks revision ties deterministically', () => {
    const a = { ...sample(), writer: 'a' }
    const b = { ...sample(), writer: 'b' }
    expect(mergeSnapshots(a, b).writer).toBe('b')
    expect(mergeSnapshots(b, a).writer).toBe('b')
  })
})
