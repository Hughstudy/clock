import { describe, expect, it, vi } from 'vitest'
import { spec } from '../data/spec'
import { applyAction, standingFocusResult, type AppAction } from '../logic/app'
import { encodeSnapshot, SNAPSHOT_VERSION } from '../logic/snapshot'
import { readingBookmarkSource } from '../logic/reading-story'
import { sessionScheduleKey } from '../logic/timer'
import type { AppSnapshot } from '../logic/types'
import { createLock, type LockRunner } from './locks'
import { SnapshotStore, type KeyValueStorage } from './storage'
import { onExternalWrite, SNAPSHOT_KEY } from './browser-store'
import { feedbackCatalog } from '../data/encouragement'

const KEY = 'test:snapshot'
const MIN = 60_000
const T0 = Date.UTC(2026, 9, 28, 9)
const utcKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)

class MemoryStorage implements KeyValueStorage {
  readonly data = new Map<string, string>()
  failWrites = false
  failReads = false
  getItem(key: string): string | null {
    if (this.failReads) throw new DOMException('blocked', 'SecurityError')
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new DOMException('full', 'QuotaExceededError')
    this.data.set(key, value)
  }
}

/** One lock shared by "tabs", standing in for the Web Locks API. */
function sharedLock(): LockRunner {
  let tail: Promise<unknown> = Promise.resolve()
  return {
    run<T>(task: () => T | Promise<T>) {
      const result = tail.then(task, task)
      tail = result.catch(() => undefined)
      return result
    },
  }
}

function tab(storage: KeyValueStorage | null, writerId: string, lock: LockRunner | null = sharedLock()): SnapshotStore {
  return new SnapshotStore({ key: KEY, storage, lock, spec, writerId, now: () => T0, timeZone: () => 'Europe/Berlin' })
}

function act(store: SnapshotStore, action: AppAction, now: number) {
  return store.transact((latest) => {
    const durable = store.durableSnapshot
    const t = applyAction(latest, action, { now, dateKeyOf: utcKey, quoteCatalog: feedbackCatalog.entries,
      durableReadingRecords: durable?.datasetGeneration === latest.datasetGeneration ? durable.records : [] }, spec)
    return { snapshot: t.snapshot, changed: t.changed, value: t.completion }
  })
}

describe('reading chapter in the focus record transaction', () => {
  async function startBook(store: SnapshotStore) {
    await store.transact(latest => ({ changed: true, value: null, snapshot: { ...latest,
      scenes: { ...latest.scenes, focus: { ...latest.scenes.focus, remaining: ['F3'] } } } }))
    return act(store, { type: 'startFocus', sessionId: 'reading', timeZone: 'UTC', durationMinutes: 25 }, T0)
  }

  it('commits a failed result and ticket together on retry, only once across tabs', async () => {
    const storage = new MemoryStorage(), lock = sharedLock()
    const local = tab(storage, 'a', lock), peer = tab(storage, 'b', lock)
    await startBook(local)
    storage.failWrites = true
    const pending = await act(local, { type: 'reconcile' }, T0 + 25 * 60_000)
    expect(pending.saved).toBe(false)
    expect(local.snapshot.records[0]?.reading?.archive).toBe('page')
    expect(local.savedRecordIds.has('reading')).toBe(false)
    expect(readingBookmarkSource(local.durableSnapshot!.records)).toBeUndefined()
    storage.failWrites = false
    await Promise.all([act(peer, { type: 'reconcile' }, T0 + 27 * 60_000), act(local, { type: 'reconcile' }, T0 + 27 * 60_000)])
    const confirmed = tab(storage, 'after').durableSnapshot!
    expect(confirmed.records).toHaveLength(1)
    expect(readingBookmarkSource(confirmed.records)?.sessionId).toBe('reading')
    expect(confirmed.timer.completedFocusCount).toBe(1)
  })

  it('drops a provisional ticket when a peer already extended the clock', async () => {
    const storage = new MemoryStorage(), lock = sharedLock()
    const local = tab(storage, 'a', lock), peer = tab(storage, 'b', lock)
    await startBook(local)
    storage.failWrites = true
    await act(local, { type: 'reconcile' }, T0 + 25 * 60_000)
    storage.failWrites = false
    await act(peer, { type: 'adjustRemaining', sessionId: 'reading', expectedTimingRevision: 0, remainingMinutes: 20 }, T0 + 15 * 60_000)
    await act(local, { type: 'reconcile' }, T0 + 26 * 60_000)
    expect(local.snapshot.timer.session?.id).toBe('reading')
    expect(local.durableSnapshot!.records).toHaveLength(0)
    await act(local, { type: 'end', sessionId: 'reading' }, T0 + 28 * 60_000)
    expect(local.durableSnapshot!.records[0]?.reading).toMatchObject({ stage: 'linger', archive: 'note' })
    expect(readingBookmarkSource(local.durableSnapshot!.records)).toBeUndefined()
  })

  it('does not use an unsaved first chapter as the next session’s starting bookmark', async () => {
    const storage = new MemoryStorage(), local = tab(storage, 'a')
    await startBook(local)
    storage.failWrites = true
    await act(local, { type: 'reconcile' }, T0 + 25 * 60_000)
    await local.transact(latest => ({ changed: true, value: null, snapshot: { ...latest,
      scenes: { ...latest.scenes, focus: { ...latest.scenes.focus, remaining: ['F3'] } } } }))
    await act(local, { type: 'startFocus', sessionId: 'another', durationMinutes: 25, timeZone: 'UTC' }, T0 + 26 * 60_000)
    expect(local.snapshot.timer.session?.reading).toMatchObject({ variant: 'chapter', bookmark: 'original' })
    expect(readingBookmarkSource(local.durableSnapshot!.records)).toBeUndefined()
    storage.failWrites = false
    await act(local, { type: 'reconcile' }, T0 + 27 * 60_000)
    expect(readingBookmarkSource(local.durableSnapshot!.records)?.sessionId).toBe('reading')
    expect(local.durableSnapshot!.timer.session?.reading?.bookmark).toBe('original')
  })
})

describe('durable quote favorites', () => {
  const quote = feedbackCatalog.entries.find(q => q.pool === 'ASKG')!
  const favorite = (selected: boolean, expectedRev: number | null): AppAction =>
    ({ type: 'setQuoteFavorite', quote, selected, expectedRev, requestedAt: T0 })

  it('keeps old durable favorite visible through failed cancellation and retry', async () => {
    const storage = new MemoryStorage(), store = tab(storage, 'a')
    await act(store, favorite(true, null), T0)
    storage.failWrites = true
    expect((await act(store, favorite(false, 1), T0 + 1)).saved).toBe(false)
    expect(store.snapshot.quoteFavorites[0]?.text).toBe('')
    expect(store.durableSnapshot?.quoteFavorites[0]?.text).toBe(quote.text)
    storage.failWrites = false
    await act(store, { type: 'reconcile' }, T0 + 2)
    expect(store.durableSnapshot?.quoteFavorites[0]?.deletedAt).toBe(T0 + 1)
    expect(store.durableSnapshot?.quoteFavorites).toHaveLength(1)
  })

  it('does not replay a failed stale cancellation over a newer explicit refavorite', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, favorite(true, null), T0)
    const remote = tab(storage, 'b', lock)
    storage.failWrites = true
    await act(local, favorite(false, 1), T0 + 1)
    storage.failWrites = false
    await act(remote, favorite(false, 1), T0 + 2)
    await act(remote, favorite(true, 2), T0 + 3)
    await act(local, { type: 'reconcile' }, T0 + 4)
    expect(local.snapshot.quoteFavorites[0]).toMatchObject({ rev: 3, deletedAt: null, text: quote.text })
    expect(stored(storage).quoteFavorites).toHaveLength(1)
  })

  it('serializes duplicate clicks in two tabs without changing the captured time', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), a = tab(storage, 'a', lock), b = tab(storage, 'b', lock)
    await Promise.all([act(a, favorite(true, null), T0), act(b, favorite(true, null), T0 + 100)])
    expect(stored(storage).quoteFavorites).toHaveLength(1)
    expect(stored(storage).quoteFavorites[0]).toMatchObject({ rev: 1, savedAt: T0, deletedAt: null })
  })
})

function stored(storage: MemoryStorage): AppSnapshot {
  return JSON.parse(storage.data.get(KEY) ?? 'null') as AppSnapshot
}

describe('same-session remaining-time edits', () => {
  const start = { type: 'startFocus' as const, sessionId: 'current', timeZone: 'UTC' }
  const adjust = (remainingMinutes: number, expectedTimingRevision = 0): Extract<AppAction, { type: 'adjustRemaining' }> =>
    ({ type: 'adjustRemaining', sessionId: 'current', remainingMinutes, expectedTimingRevision, generation: 0 })

  it('serializes two edits from the same clock, then reopens and settles the accepted deadline once', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), a = tab(storage, 'a', lock)
    await act(a, start, T0)
    const b = tab(storage, 'b', lock)
    await Promise.all([act(a, adjust(10), T0 + 8 * MIN), act(b, adjust(5), T0 + 9 * MIN)])
    const reopened = tab(storage, 'reopened', lock)
    expect(reopened.snapshot.timer.session).toMatchObject({ id: 'current', deadline: T0 + 18 * MIN, durationMs: 18 * MIN, initialDurationMs: 25 * MIN })
    await Promise.all([act(reopened, { type: 'reconcile' }, T0 + 19 * MIN), act(a, adjust(10), T0 + 19 * MIN)])
    expect(stored(storage).records).toMatchObject([{ sessionId: 'current', elapsedMs: 18 * MIN, endedAt: T0 + 18 * MIN }])
    expect(stored(storage).timer.completedFocusCount).toBe(1)
    expect(stored(storage).participations).toHaveLength(1)
  })

  it('retries a failed adjustment beside an unrelated peer write with the original adjusted deadline', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, start, T0)
    const peer = tab(storage, 'b', lock)
    storage.failWrites = true
    const at = T0 + 8 * MIN + 357
    expect((await act(local, adjust(10), at)).saved).toBe(false)
    expect(local.snapshot.timer.session).toMatchObject({ deadline: at + 10 * MIN })
    expect(local.durableSnapshot?.timer.session).toMatchObject({ deadline: T0 + 25 * MIN })
    storage.failWrites = false
    await act(peer, { type: 'updateSettings', patch: { motionEnabled: false } }, at + MIN)
    local.receive(storage.getItem(KEY))
    await act(local, { type: 'reconcile' }, at + 2 * MIN)
    expect(tab(storage, 'reloaded').snapshot).toMatchObject({ settings: { motionEnabled: false },
      timer: { session: { id: 'current', durationMs: 18 * MIN + 357, deadline: at + 10 * MIN } } })
  })

  it.each(['storage event', 'locked read'])('keeps the accepted plan after a peer adjusts twice back to the original deadline (%s)', async delivery => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, start, T0)
    const peer = tab(storage, 'b', lock), at = T0 + 8 * MIN
    storage.failWrites = true
    await act(local, adjust(20), at)
    storage.failWrites = false
    await act(peer, adjust(5), at)
    await act(peer, adjust(17, 1), at)
    if (delivery === 'storage event') local.receive(storage.getItem(KEY))
    await act(local, { type: 'reconcile' }, at + MIN)
    expect(stored(storage).timer.session).toMatchObject({ id: 'current', durationMs: 25 * MIN,
      deadline: T0 + 25 * MIN, timingRevision: 2 })
  })

  it('rejects an editor opened on a failed-write fork when the accepted clock has the same revision', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, start, T0)
    const peer = tab(storage, 'b', lock), at = T0 + 8 * MIN
    storage.failWrites = true
    await act(local, adjust(20), at)
    const editor = { ...adjust(3, 1), expectedSchedule: sessionScheduleKey(local.snapshot.timer.session!) }
    storage.failWrites = false
    await act(peer, adjust(6), at)
    await act(local, editor, at + MIN)
    expect(stored(storage).timer.session).toMatchObject({ id: 'current', durationMs: 14 * MIN, deadline: T0 + 14 * MIN, timingRevision: 1 })
  })

  it.each(['focus','rest'] as const)('discards a provisional manual %s ending from a superseded plan even if elapsed matches', async kind => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, kind === 'focus' ? start : { ...start, type: 'startBreak' }, T0)
    const peer = tab(storage, 'b', lock)
    await act(peer, adjust(10), T0 + MIN)
    storage.failReads = true
    expect((await act(local, { type: 'end', sessionId: 'current' }, T0 + 2 * MIN)).saved).toBe(false)
    storage.failReads = false
    await act(local, { type: 'reconcile' }, T0 + 3 * MIN)
    expect(local.snapshot.records).toEqual([])
    expect(local.snapshot.restMemories).toEqual([])
    expect(local.snapshot.timer.session).toMatchObject({ id: 'current', deadline: T0 + 11 * MIN })
  })

  it('rejects a provisional expiry on a losing schedule while preserving a later explicit start, note and manual ending', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, start, T0)
    const peer = tab(storage, 'b', lock)
    storage.failWrites = true
    await act(local, adjust(2), T0 + MIN)
    storage.failWrites = false
    await act(peer, adjust(20), T0 + MIN)
    storage.failReads = true
    await act(local, { type: 'reconcile' }, T0 + 3 * MIN)
    await act(local, { type: 'startFocus', sessionId: 'later', timeZone: 'UTC' }, T0 + 4 * MIN)
    await act(local, { type: 'markThought', thoughtId: 'idea', timeZone: 'UTC' }, T0 + 4 * MIN + 100)
    await act(local, { type: 'end', sessionId: 'later' }, T0 + 5 * MIN)
    storage.failReads = false
    await act(local, { type: 'reconcile' }, T0 + 6 * MIN)
    const reopened = tab(storage, 'reopened')
    expect(reopened.snapshot.timer).toMatchObject({ completedFocusCount: 0, session: { id: 'current', deadline: T0 + 21 * MIN } })
    expect(reopened.snapshot.records).toMatchObject([{ sessionId: 'later', elapsedMs: MIN, endReason: 'manual' }])
    expect(reopened.snapshot.participations.map(p => p.sessionId)).toEqual(['current', 'later'])
    expect(reopened.snapshot.thoughts).toMatchObject([{ id: 'idea', sessionId: 'later' }])
  })

  it.each(['initialDurationMs','targetMs'] as const)('only confirms a result with matching %s on disk', async field => {
    const storage = new MemoryStorage(), store = tab(storage, 'a')
    await act(store, start, T0)
    await act(store, adjust(10), T0 + MIN)
    await act(store, { type: 'end', sessionId: 'current' }, T0 + 2 * MIN)
    expect(store.savedRecordIds.has('current')).toBe(true)
    storage.failWrites = true
    await store.transact(latest => ({ snapshot: { ...latest, records: latest.records.map(record => ({ ...record, [field]: 20 * MIN })) },
      changed: true, value: null }))
    expect(store.savedRecordIds.has('current')).toBe(false)
  })
})

describe('SnapshotStore persistence', () => {
  it('starts with defaults and writes only when something changes', async () => {
    const storage = new MemoryStorage()
    const store = tab(storage, 'a')
    expect(store.status).toEqual({ persistence: 'saved', notice: null })
    await act(store, { type: 'reconcile' }, T0)
    expect(storage.data.has(KEY)).toBe(false)

    const commit = await act(store, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    expect(commit.saved).toBe(true)
    expect(stored(storage)).toMatchObject({ revision: 1, writer: 'a', timer: { session: { id: 's1', status: 'running' } } })
  })

  it('restores running and paused sessions after a reload', async () => {
    const storage = new MemoryStorage()
    const first = tab(storage, 'a')
    await act(first, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    expect(tab(storage, 'b').snapshot.timer.session).toMatchObject({
      status: 'running', id: 's1', durationMs: 25 * MIN, deadline: T0 + 25 * MIN, timeZone: 'UTC', startedAt: T0, step: null,
    })

    await act(first, { type: 'pause' }, T0 + 5 * MIN)
    expect(tab(storage, 'c').snapshot.timer.session).toMatchObject({
      status: 'paused', id: 's1', durationMs: 25 * MIN, remainingMs: 20 * MIN, timeZone: 'UTC', startedAt: T0, step: null,
    })
  })

  it('credits background expiry once when the app reopens', async () => {
    const storage = new MemoryStorage()
    await act(tab(storage, 'a'), { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    const reopened = tab(storage, 'b')
    const first = await act(reopened, { type: 'reconcile' }, T0 + 90 * MIN)
    const repeat = await act(reopened, { type: 'reconcile' }, T0 + 91 * MIN)
    expect(first.value?.credited).toBe(true)
    expect(repeat.value).toBeNull()
    expect(stored(storage).records).toHaveLength(1)
    expect(stored(storage).timer).toEqual({ phase: 'shortBreak', session: null, completedFocusCount: 1 })
  })
})

describe('SnapshotStore across tabs', () => {
  it('migrates an ambiguous v8 prepared rest without restoring a result or retiring the mode', async () => {
    const storage = new MemoryStorage(), first = tab(storage, 'a')
    await act(first, { type: 'startFocus', durationMinutes: 1, sessionId: 'focus', timeZone: 'UTC' }, T0)
    await act(first, { type: 'reconcile' }, T0 + MIN)
    const { restSuggestionSessionId: _, ...legacy } = stored(storage)
    storage.data.set(KEY, JSON.stringify({ ...legacy, version: 8 }))
    const reopened = tab(storage, 'v9')
    expect(reopened.status.notice).toBeNull()
    expect(standingFocusResult(reopened.snapshot, T0 + 2 * MIN, spec, reopened.savedRecordIds)).toBeNull()
    await act(reopened, { type: 'reconcile', opening: true }, T0 + 62 * MIN)
    expect(stored(storage)).toMatchObject({ version: SNAPSHOT_VERSION, restSuggestionSessionId: null, timer: legacy.timer,
      records: legacy.records, participations: legacy.participations })
  })

  it('migrates an active v8 session and creates its suggestion only when it actually expires', async () => {
    const storage = new MemoryStorage(), first = tab(storage, 'a')
    await act(first, { type: 'startFocus', durationMinutes: 1, sessionId: 'focus', timeZone: 'UTC' }, T0)
    const { restSuggestionSessionId: _, ...legacy } = stored(storage)
    storage.data.set(KEY, JSON.stringify({ ...legacy, version: 8 }))
    const reopened = tab(storage, 'v9')
    expect(reopened.snapshot.timer).toEqual(legacy.timer)
    expect(reopened.snapshot.restSuggestionSessionId).toBeNull()
    await act(reopened, { type: 'reconcile', opening: true }, T0 + MIN)
    await act(reopened, { type: 'reconcile', opening: true }, T0 + 2 * MIN)
    expect(standingFocusResult(reopened.snapshot, T0 + 2 * MIN, spec, reopened.savedRecordIds)).toMatchObject({ sessionId: 'focus', saved: true })
    expect(stored(storage)).toMatchObject({ version: SNAPSHOT_VERSION, restSuggestionSessionId: 'focus', timer: { completedFocusCount: 1 } })
    expect(stored(storage).records).toHaveLength(1)
    expect(stored(storage).participations).toEqual(legacy.participations)
  })

  it.each(['shortBreak', 'longBreak'] as const)('persists explicit %s through recent and late cold opens', async phase => {
    const storage = new MemoryStorage(), first = tab(storage, 'a')
    await act(first, { type: 'startFocus', durationMinutes: 1, sessionId: 'focus', timeZone: 'UTC' }, T0)
    await act(first, { type: 'reconcile' }, T0 + MIN)
    await act(first, { type: 'prepare', phase: 'focus', expectedPhase: 'shortBreak' }, T0 + 2 * MIN)
    await act(first, { type: 'prepare', phase, expectedPhase: 'focus' }, T0 + 3 * MIN)
    for (const now of [T0 + 4 * MIN, T0 + 62 * MIN]) {
      const reopened = tab(storage, `reopened-${now}`)
      expect(standingFocusResult(reopened.snapshot, now, spec, reopened.savedRecordIds)).toBeNull()
      await act(reopened, { type: 'reconcile', opening: true }, now)
      expect(reopened.snapshot).toMatchObject({ restSuggestionSessionId: null, timer: { phase, session: null, completedFocusCount: 1 } })
      expect(reopened.snapshot.records).toHaveLength(1)
      expect(reopened.snapshot.participations).toHaveLength(1)
    }
  })

  it('restores a proven suggestion and settles concurrent expiry only once', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), a = tab(storage, 'a', lock), b = tab(storage, 'b', lock)
    await act(a, { type: 'startFocus', durationMinutes: 1, sessionId: 'focus', timeZone: 'UTC' }, T0)
    await Promise.all([act(a, { type: 'reconcile', opening: true }, T0 + MIN), act(b, { type: 'reconcile', opening: true }, T0 + MIN)])
    const reopened = tab(storage, 'reopened')
    expect(standingFocusResult(reopened.snapshot, T0 + 2 * MIN, spec, reopened.savedRecordIds)).toEqual({ sessionId: 'focus', phase: 'focus', elapsedMs: MIN, saved: true })
    await act(reopened, { type: 'reconcile', opening: true }, T0 + 62 * MIN)
    expect(reopened.snapshot).toMatchObject({ restSuggestionSessionId: null, timer: { phase: 'focus', session: null, completedFocusCount: 1 } })
    expect(reopened.snapshot.records).toHaveLength(1)
    expect(reopened.snapshot.participations).toHaveLength(1)
  })

  it.each(['receive', 'locked read'])('keeps failed explicit preparation with an unrelated peer preference through %s', async delivery => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, { type: 'startFocus', durationMinutes: 1, sessionId: 'focus', timeZone: 'UTC' }, T0)
    await act(local, { type: 'reconcile' }, T0 + MIN)
    const peer = tab(storage, 'z', lock)
    storage.failWrites = true
    await act(local, { type: 'prepare', phase: 'focus', expectedPhase: 'shortBreak' }, T0 + 2 * MIN)
    expect((await act(local, { type: 'prepare', phase: 'shortBreak', expectedPhase: 'focus' }, T0 + 3 * MIN)).saved).toBe(false)
    storage.failWrites = false
    await act(peer, { type: 'updateSettings', patch: { soundEnabled: true } }, T0 + 4 * MIN)
    if (delivery === 'receive') local.receive(storage.getItem(KEY))
    await act(local, { type: 'reconcile', opening: true }, T0 + 62 * MIN)
    expect(stored(storage)).toMatchObject({ restSuggestionSessionId: null, settings: { soundEnabled: true }, timer: { phase: 'shortBreak', session: null } })
  })

  it.each(['receive', 'locked read'])('does not let a failed stale retirement undo a peer explicit rest through %s', async delivery => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'z', lock)
    await act(local, { type: 'startFocus', durationMinutes: 1, sessionId: 'focus', timeZone: 'UTC' }, T0)
    await act(local, { type: 'reconcile' }, T0 + MIN)
    const peer = tab(storage, 'a', lock)
    storage.failWrites = true
    await act(local, { type: 'reconcile', opening: true }, T0 + 62 * MIN)
    expect(local.snapshot.timer.phase).toBe('focus')
    storage.failWrites = false
    await act(peer, { type: 'prepare', phase: 'focus', expectedPhase: 'shortBreak' }, T0 + 63 * MIN)
    await act(peer, { type: 'prepare', phase: 'shortBreak', expectedPhase: 'focus' }, T0 + 64 * MIN)
    if (delivery === 'receive') local.receive(storage.getItem(KEY))
    await act(local, { type: 'reconcile', opening: true }, T0 + 65 * MIN)
    expect(stored(storage)).toMatchObject({ restSuggestionSessionId: null, timer: { phase: 'shortBreak', session: null, completedFocusCount: 1 } })
    expect(stored(storage).records).toHaveLength(1)
  })

  it.each(['receive', 'locked read'])('preserves a failed pause beside a peer preference through %s', async delivery => {
    const storage = new MemoryStorage()
    const local = tab(storage, 'a')
    await act(local, { type: 'start', sessionId: 'focus', timeZone: 'UTC' }, T0)
    const peer = tab(storage, 'z')
    storage.failWrites = true
    await act(local, { type: 'pause', sessionId: 'focus' }, T0 + MIN)
    await act(local, { type: 'updateSettings', patch: { soundEnabled: true, durationsMinutes: { shortBreak: 8 } } }, T0 + MIN)
    storage.failWrites = false
    await act(peer, { type: 'updateSettings', patch: { motionEnabled: false, durationsMinutes: { longBreak: 20 } } }, T0 + 2 * MIN)
    if (delivery === 'receive') local.receive(storage.getItem(KEY))
    await act(local, { type: 'reconcile' }, T0 + 4 * MIN)
    expect(stored(storage).settings).toMatchObject({ soundEnabled: true, motionEnabled: false, durationsMinutes: { shortBreak: 8, longBreak: 20 } })
    expect(stored(storage).timer.session).toMatchObject({ id: 'focus', status: 'paused', remainingMs: 24 * MIN })
    await act(local, { type: 'end', sessionId: 'focus' }, T0 + 5 * MIN)
    expect(stored(storage).records[0]?.elapsedMs).toBe(MIN)
  })

  it('does not resurrect a failed pause over a durable end and subsequent peer session', async () => {
    const storage = new MemoryStorage()
    const local = tab(storage, 'z')
    await act(local, { type: 'start', sessionId: 'old', timeZone: 'UTC' }, T0)
    const peer = tab(storage, 'a')
    storage.failWrites = true
    await act(local, { type: 'pause', sessionId: 'old' }, T0 + MIN)
    await act(local, { type: 'updateSettings', patch: { durationsMinutes: { shortBreak: 8 } } }, T0 + MIN)
    storage.failWrites = false
    await act(peer, { type: 'end', sessionId: 'old' }, T0 + 2 * MIN)
    await act(peer, { type: 'start', sessionId: 'new', timeZone: 'UTC' }, T0 + 3 * MIN)
    await act(local, { type: 'reconcile' }, T0 + 4 * MIN)
    expect(stored(storage).timer.session).toMatchObject({ id: 'new', status: 'running', deadline: T0 + 28 * MIN })
    expect(stored(storage).records).toMatchObject([{ sessionId: 'old', elapsedMs: 2 * MIN }])
    expect(stored(storage).settings.durationsMinutes.shortBreak).toBe(8)
  })

  it('keeps a durable default reset and resolves a conflicting local duration by field', async () => {
    const storage = new MemoryStorage()
    const local = tab(storage, 'z')
    await act(local, { type: 'startFocus', sessionId: 'one-off', durationMinutes: 5, timeZone: 'UTC' }, T0)
    await act(local, { type: 'end', sessionId: 'one-off' }, T0)
    const peer = tab(storage, 'a')
    storage.failWrites = true
    await act(local, { type: 'updateSettings', patch: { durationsMinutes: { focus: 30, shortBreak: 8 } } }, T0)
    storage.failWrites = false
    await act(peer, { type: 'updateSettings', patch: { durationsMinutes: { focus: 40 } } }, T0)
    await act(local, { type: 'reconcile' }, T0)
    expect(stored(storage)).toMatchObject({ lastFocusMinutes: null, settings: { durationsMinutes: { focus: 40, shortBreak: 8 } } })
  })

  it('keeps the factual rest ending through an unrelated write without reviving its timer', async () => {
    const storage = new MemoryStorage()
    const local = tab(storage, 'a')
    await act(local, { type: 'startBreak', sessionId: 'rest', timeZone: 'UTC' }, T0)
    const peer = tab(storage, 'z')
    storage.failWrites = true
    await act(local, { type: 'end', sessionId: 'rest' }, T0 + 600)
    expect(local.snapshot.restMemories).toHaveLength(1)
    expect(local.durableSnapshot?.restMemories).toEqual([])
    storage.failWrites = false
    await act(peer, { type: 'updateSettings', patch: { motionEnabled: false } }, T0 + 1000)
    local.receive(storage.getItem(KEY))
    await act(local, { type: 'reconcile' }, T0 + 30 * MIN)
    expect(stored(storage)).toMatchObject({ timer: { session: null }, settings: { motionEnabled: false },
      restMemories: [{ sessionId: 'rest', elapsedMs: 600 }],
      lastRestEnd: { sessionId: 'rest', elapsedMs: 600 }, scenes: { lastEnded: { sessionId: 'rest', elapsedMs: 600 } } })
  })

  it('keeps the saved rest when another tab retries a different ending and does not resurrect an old memory across generations', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'z', lock)
    await act(local, { type: 'startBreak', sessionId: 'rest', timeZone: 'UTC' }, T0)
    const other = tab(storage, 'a', lock)
    storage.failWrites = true
    await act(local, { type: 'end', sessionId: 'rest' }, T0 + 600)
    storage.failWrites = false
    await act(other, { type: 'reconcile' }, T0 + 5 * MIN)
    await act(local, { type: 'reconcile' }, T0 + 6 * MIN)
    expect(tab(storage, 'reopened').snapshot.restMemories).toMatchObject([{ sessionId: 'rest', endReason: 'deadline', elapsedMs: 5 * MIN }])
    const old = stored(storage)
    storage.data.set(KEY, JSON.stringify({ ...old, datasetGeneration: old.datasetGeneration + 1, restMemories: [], lastRestEnd: null }))
    await act(local, { type: 'reconcile' }, T0 + 7 * MIN)
    expect(local.durableSnapshot?.restMemories).toEqual([])
    expect(local.snapshot.restMemories).toEqual([])
  })

  it.each(['paused', 'rescheduled'] as const)('rejects a deadline from a failed read after a peer %s the same rest', async position => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, { type: 'startBreak', sessionId: 'rest', timeZone: 'UTC' }, T0)
    const peer = tab(storage, 'b', lock)
    await act(peer, { type: 'pause', sessionId: 'rest' }, T0 + MIN)
    if (position === 'rescheduled') await act(peer, { type: 'resume', sessionId: 'rest' }, T0 + 4 * MIN)
    storage.failReads = true
    expect((await act(local, { type: 'reconcile' }, T0 + 5 * MIN)).saved).toBe(false)
    expect(local.snapshot.restMemories).toHaveLength(1)
    storage.failReads = false
    await act(local, { type: 'reconcile' }, T0 + 6 * MIN)
    expect(local.durableSnapshot?.restMemories).toEqual([])
    expect(local.durableSnapshot?.lastRestEnd).toBeNull()
    expect(local.durableSnapshot?.scenes.lastEnded).toBeNull()
    expect(local.snapshot.timer.session).toMatchObject({ id: 'rest', status: position === 'paused' ? 'paused' : 'running' })
    if (position === 'rescheduled') {
      await act(local, { type: 'reconcile' }, T0 + 9 * MIN)
      expect(local.snapshot.restMemories).toMatchObject([{ sessionId: 'rest', elapsedMs: 5 * MIN, endedAt: T0 + 8 * MIN }])
    }
  })

  it.each(['paused', 'rescheduled'] as const)('rejects an unconfirmed focus deadline after a peer %s its clock', async position => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, { type: 'startFocus', sessionId: 'focus-race', timeZone: 'UTC', durationMinutes: 5 }, T0)
    const peer = tab(storage, 'b', lock)
    await act(peer, { type: 'pause', sessionId: 'focus-race' }, T0 + MIN)
    if (position === 'rescheduled') await act(peer, { type: 'resume', sessionId: 'focus-race' }, T0 + 4 * MIN)
    storage.failReads = true
    expect((await act(local, { type: 'reconcile' }, T0 + 5 * MIN)).saved).toBe(false)
    expect(local.snapshot.records).toHaveLength(1)
    storage.failReads = false
    await act(local, { type: 'reconcile' }, T0 + 6 * MIN)
    expect(local.durableSnapshot?.records).toEqual([])
    expect(local.snapshot.timer).toMatchObject({ completedFocusCount: 0, session: { id: 'focus-race', status: position === 'paused' ? 'paused' : 'running' } })
    expect(local.snapshot.restSuggestionSessionId).toBeNull()
    expect(local.snapshot.scenes.lastEnded).toBeNull()
    expect(local.savedRecordIds.size).toBe(0)
    if (position === 'rescheduled') {
      await act(local, { type: 'reconcile' }, T0 + 9 * MIN)
      expect(local.snapshot.records).toMatchObject([{ sessionId: 'focus-race', elapsedMs: 5 * MIN, endedAt: T0 + 8 * MIN }])
      expect(local.snapshot.timer.completedFocusCount).toBe(1)
    }
  })

  it.each([true, false])('rechecks an unconfirmed focus manual end against a peer pause (elapsed agrees: %s)', async agrees => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, { type: 'startFocus', sessionId: 'manual-race', timeZone: 'UTC' }, T0)
    const peer = tab(storage, 'b', lock)
    await act(peer, { type: 'pause', sessionId: 'manual-race' }, T0 + MIN)
    storage.failReads = true
    await act(local, { type: 'end', sessionId: 'manual-race' }, T0 + (agrees ? MIN : 2 * MIN))
    storage.failReads = false
    local.receive(storage.getItem(KEY))
    await act(local, { type: 'reconcile' }, T0 + 3 * MIN)
    expect(local.snapshot.timer.completedFocusCount).toBe(0)
    if (agrees) {
      expect(local.snapshot.timer.session).toBeNull()
      expect(local.durableSnapshot?.records).toMatchObject([{ sessionId: 'manual-race', elapsedMs: MIN, endReason: 'manual' }])
    } else {
      expect(local.snapshot.timer.session).toMatchObject({ id: 'manual-race', status: 'paused' })
      expect(local.durableSnapshot?.records).toEqual([])
    }
  })

  it('keeps the later local rest result when a peer saved only the shared first ending', async () => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, { type: 'startBreak', sessionId: 'first', timeZone: 'UTC' }, T0)
    const peer = tab(storage, 'b', lock)
    storage.failWrites = true
    await act(local, { type: 'end', sessionId: 'first' }, T0 + 100)
    await act(local, { type: 'startBreak', sessionId: 'second', timeZone: 'UTC' }, T0 + 200)
    await act(local, { type: 'end', sessionId: 'second' }, T0 + 700)
    storage.failWrites = false
    await act(peer, { type: 'end', sessionId: 'first' }, T0 + 125)
    local.receive(storage.getItem(KEY))
    await act(local, { type: 'reconcile' }, T0 + 1000)
    expect(stored(storage).restMemories).toHaveLength(2)
    expect(stored(storage).restMemories).toContainEqual(expect.objectContaining({ sessionId: 'first', elapsedMs: 125 }))
    expect(stored(storage).lastRestEnd).toMatchObject({ sessionId: 'second', elapsedMs: 500 })
    expect(stored(storage).scenes.lastEnded).toMatchObject({ sessionId: 'second', elapsedMs: 500 })
  })

  it.each([true, false])('rechecks a provisional manual ending against a saved pause (elapsed agrees: %s)', async agrees => {
    const storage = new MemoryStorage(), lock = sharedLock(), local = tab(storage, 'a', lock)
    await act(local, { type: 'startBreak', sessionId: 'rest', timeZone: 'UTC' }, T0)
    const peer = tab(storage, 'b', lock)
    await act(peer, { type: 'pause', sessionId: 'rest' }, T0 + MIN)
    storage.failReads = true
    await act(local, { type: 'end', sessionId: 'rest' }, T0 + (agrees ? MIN : 2 * MIN))
    storage.failReads = false
    await act(local, { type: 'reconcile' }, T0 + 3 * MIN)
    if (agrees) {
      expect(local.snapshot.timer.session).toBeNull()
      expect(local.durableSnapshot?.restMemories).toMatchObject([{ sessionId: 'rest', elapsedMs: MIN, endReason: 'manual' }])
    } else {
      expect(local.snapshot.timer.session).toMatchObject({ id: 'rest', status: 'paused' })
      expect(local.durableSnapshot?.restMemories).toEqual([])
    }
  })

  it('keeps an already started rest while converging on the durable focus ending', async () => {
    const storage = new MemoryStorage()
    const local = tab(storage, 'a')
    await act(local, { type: 'start', sessionId: 'focus', timeZone: 'UTC' }, T0)
    const peer = tab(storage, 'z')
    storage.failWrites = true
    await act(local, { type: 'end', sessionId: 'focus' }, T0 + MIN)
    await act(local, { type: 'startBreak', sessionId: 'rest', timeZone: 'UTC' }, T0 + MIN)
    storage.failWrites = false
    await act(peer, { type: 'end', sessionId: 'focus' }, T0 + 2 * MIN)
    await act(local, { type: 'reconcile' }, T0 + 3 * MIN)
    expect(stored(storage).timer.session).toMatchObject({ id: 'rest', status: 'running', deadline: T0 + 6 * MIN })
    expect(stored(storage).records).toMatchObject([{ sessionId: 'focus', elapsedMs: 2 * MIN }])
  })

  it('keeps a competing durable edit and draft when a failed writer retries', async () => {
    const storage = new MemoryStorage()
    const local = tab(storage, 'z')
    const other = tab(storage, 'a')
    await act(local, { type: 'markThought', thoughtId: 'note', timeZone: 'UTC' }, T0)
    const editor = { id: 'editor', thoughtId: 'note', sessionId: null, createdAt: T0, dateKey: utcKey(T0),
      timeZone: 'UTC', baseRev: 1, text: 'input' }
    await act(local, { type: 'writeDraft', draft: editor, expectedStamp: null, stamp: 'first' }, T0)
    storage.failWrites = true
    await act(local, { type: 'saveThoughtText', thoughtId: 'note', text: 'a local phrase', draft: editor,
      expectedStamp: 'first', stamp: 'local', timeZone: 'UTC' }, T0)
    expect(local.durableSnapshot?.thoughts[0]?.text).toBe('')
    storage.failWrites = false
    await act(other, { type: 'saveThoughtText', thoughtId: 'note', text: 'remote accepted', draft: editor,
      expectedStamp: 'first', stamp: 'remote', timeZone: 'UTC' }, T0)
    await act(other, { type: 'writeDraft', draft: { ...editor, text: 'newer draft', baseRev: 2 },
      expectedStamp: 'remote', stamp: 'remote-2' }, T0)
    await act(local, { type: 'reconcile' }, T0)
    expect(stored(storage).thoughts[0]?.text).toBe('remote accepted')
    expect(stored(storage).thoughtDraft?.text).toBe('newer draft')
  })
  it('BD08 distinguishes already durable A from failed B, then saves current draft and B exactly once', async () => {
    const storage = new MemoryStorage()
    const session = tab(storage, 'here')
    await act(session, { type: 'markThought', thoughtId: 'A', timeZone: 'UTC' }, T0)
    storage.failWrites = true
    const failed = await act(session, { type: 'markThought', thoughtId: 'B', timeZone: 'UTC' }, T0 + 1)
    expect(failed.saved).toBe(false)
    expect(session.durableSnapshot?.thoughts.map(note => note.id)).toEqual(['A'])
    expect(session.snapshot.thoughts.map(note => note.id)).toEqual(['A','B'])
    const draft = { id: 'D', thoughtId: null, sessionId: null, createdAt: T0 + 2, dateKey: utcKey(T0),
      timeZone: 'UTC', baseRev: null, text: 'later input' }
    await act(session, { type: 'writeDraft', draft, expectedStamp: null, stamp: 'D1' }, T0 + 2)
    storage.failWrites = false
    await act(session, { type: 'reconcile' }, T0 + 3)
    await act(session, { type: 'reconcile' }, T0 + 4)
    expect(stored(storage).thoughts.map(note => note.id)).toEqual(['A','B'])
    expect(stored(storage).thoughtDraft).toEqual(draft)
  })
  it.each(['storage event', 'locked read'])('keeps removed records only in memory after a %s', async (signal) => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'old')
    await act(a, { type: 'start', sessionId: 'removed', timeZone: 'UTC' }, T0)
    await act(a, { type: 'end', sessionId: 'removed' }, T0 + MIN)
    expect(a.savedRecordIds.has('removed')).toBe(true)
    storage.data.delete(KEY)
    if (signal === 'storage event') expect(a.receive(null)?.needsHeal).toBe(false)
    const recovered = await act(a, { type: 'reconcile' }, T0 + 2 * MIN)
    expect(recovered.saved).toBe(false)
    expect(a.status).toEqual({ persistence: 'memory-only', notice: { kind: 'removed' } })
    expect(a.snapshot.records).toHaveLength(1)
    expect(a.savedRecordIds.size).toBe(0)
    expect(storage.getItem(KEY)).toBeNull()

    const fresh = tab(storage, 'fresh')
    await act(fresh, { type: 'start', sessionId: 'fresh', timeZone: 'UTC' }, T0 + 3 * MIN)
    const freshBytes = storage.getItem(KEY)
    a.receive(freshBytes)
    await act(a, { type: 'start', sessionId: 'memory', timeZone: 'UTC' }, T0 + 4 * MIN)
    expect(storage.getItem(KEY)).toBe(freshBytes)
    expect(tab(storage, 'reload').snapshot.records).toHaveLength(0)
  })

  it('ignores unrelated clears on an empty store and delayed removal events after a write', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'a')
    expect(a.receive(null)).toBeNull()
    await act(a, { type: 'start', sessionId: 'still-saved', timeZone: 'UTC' }, T0)
    await act(a, { type: 'end', sessionId: 'still-saved' }, T0)
    expect(a.receive(null)).toBeNull()
    expect(a.savedRecordIds.has('still-saved')).toBe(true)
    const restricted = tab(storage, 'no-locks', null)
    storage.data.delete(KEY)
    restricted.receive(null)
    expect(restricted.status).toEqual({ persistence: 'read-only', notice: { kind: 'removed' } })
    expect(restricted.savedRecordIds.size).toBe(0)
  })

  it('observes snapshot removal and localStorage.clear while ignoring other keys and sessionStorage', () => {
    const localStorage = new MemoryStorage()
    const otherStorage = new MemoryStorage()
    const fakeWindow = Object.assign(new EventTarget(), { localStorage })
    vi.stubGlobal('window', fakeWindow)
    const listener = vi.fn()
    const stop = onExternalWrite(listener)
    const emit = (storageArea: MemoryStorage, key: string | null) =>
      fakeWindow.dispatchEvent(Object.assign(new Event('storage'), { storageArea, key, newValue: null }))
    try {
      emit(otherStorage, SNAPSHOT_KEY)
      emit(otherStorage, null)
      emit(localStorage, 'another-app')
      expect(listener).not.toHaveBeenCalled()
      emit(localStorage, SNAPSHOT_KEY)
      emit(localStorage, null)
      expect(listener.mock.calls).toEqual([[null], [null]])
    } finally {
      stop()
      vi.unstubAllGlobals()
    }
  })

  it('assigns only one ordinal when two tabs start at once', async () => {
    const storage = new MemoryStorage()
    const lock = sharedLock()
    const a = tab(storage, 'a', lock)
    const b = tab(storage, 'b', lock)
    const results = await Promise.all([
      act(a, { type: 'start', sessionId: 'first', timeZone: 'UTC' }, T0),
      act(b, { type: 'start', sessionId: 'second', timeZone: 'UTC' }, T0),
    ])
    expect(results[0]?.snapshot.timer.session?.scene).toEqual(results[1]?.snapshot.timer.session?.scene)
    expect(stored(storage).scenes.focus.ordinal).toBe(1)
    expect(stored(storage).participations.map(p => p.sessionId)).toEqual(['first'])
  })

  it('atomically records a deadline with its scene without any grant or announcement', async () => {
    const storage = new MemoryStorage()
    const lock = sharedLock()
    const a = tab(storage, 'a', lock)
    const b = tab(storage, 'b', lock)
    await act(a, { type: 'start', sessionId: 'scenes', timeZone: 'UTC', durationMinutes: 5 }, T0)
    const assignment = a.snapshot.timer.session?.scene
    await Promise.all([act(a, { type: 'reconcile' }, T0 + 5 * MIN), act(b, { type: 'reconcile' }, T0 + 5 * MIN)])
    const saved = stored(storage)
    expect(saved.records).toHaveLength(1)
    expect(saved.records[0]?.scene).toEqual(assignment)
    expect(saved.scenes.unlocked).toEqual([])
    expect(saved.scenes.announced).toEqual([])
    const revision = saved.revision
    await act(tab(storage, 'reloaded', lock), { type: 'reconcile' }, T0 + 6 * MIN)
    expect(stored(storage).revision).toBe(revision)
  })

  it('retains the provisional assignment after a failed start write and retry', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'a')
    storage.failWrites = true
    const failed = await act(a, { type: 'start', sessionId: 'provisional', timeZone: 'UTC' }, T0)
    expect(failed.saved).toBe(false)
    const assignment = failed.snapshot.timer.session?.scene
    expect(assignment).toBeDefined()
    storage.failWrites = false
    const retried = await act(a, { type: 'start', sessionId: 'provisional', timeZone: 'UTC' }, T0 + 1000)
    expect(retried.saved).toBe(true)
    expect(retried.snapshot.timer.session?.scene).toEqual(assignment)
    expect(retried.snapshot.scenes.focus.ordinal).toBe(1)
    expect(tab(storage, 'reloaded').snapshot.timer.session?.scene).toEqual(assignment)
  })

  it('persists the v6 migration without rerolling an active v5 assignment', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'a')
    await act(a, { type: 'start', sessionId: 'existing', timeZone: 'UTC' }, T0)
    const saved = stored(storage)
    const { reading: _notInV5, ...oldSession } = saved.timer.session!
    const old = { ...saved, version: 5,
      timer: { ...saved.timer, session: { ...oldSession, scene: { sceneId: 'F3', ordinal: 7, selectionVersion: 1 } } },
      scenes: { ...saved.scenes, focus: { ordinal: 7, cycle: 3, last: 'F3', remaining: ['F1', 'F2'] } },
    }
    storage.setItem(KEY, JSON.stringify(old))
    const upgraded = tab(storage, 'upgraded')
    const assignment = upgraded.snapshot.timer.session?.scene
    expect(assignment).toEqual(old.timer.session.scene)
    await act(upgraded, { type: 'reconcile' }, T0 + MIN)
    expect(stored(storage).version).toBe(SNAPSHOT_VERSION)
    expect(stored(storage).timer).toEqual(old.timer)
    expect(stored(storage).scenes.focus).toEqual({ ...old.scenes.focus, remaining: [] })
    expect(tab(storage, 'reloaded').snapshot.timer.session?.scene).toEqual(assignment)
  })

  it('serializes concurrent reconciles so only one credits the session', async () => {
    const storage = new MemoryStorage()
    const lock = sharedLock()
    const a = tab(storage, 'a', lock)
    const b = tab(storage, 'b', lock)
    await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    // Tab b still holds pre-start memory; both notice the expiry at once.
    const [ra, rb] = await Promise.all([
      act(a, { type: 'reconcile' }, T0 + 25 * MIN),
      act(b, { type: 'reconcile' }, T0 + 25 * MIN),
    ])
    expect([ra.value?.credited, rb.value?.credited]).toEqual([true, undefined])
    expect(stored(storage).records.map((r) => r.sessionId)).toEqual(['s1'])
  })

  it('does not let a stale tab overwrite newer state', async () => {
    const storage = new MemoryStorage()
    const lock = sharedLock()
    const a = tab(storage, 'a', lock)
    const b = tab(storage, 'b', lock)
    await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    await act(a, { type: 'reconcile' }, T0 + 25 * MIN)
    // b never received a's writes, but acts on the latest stored data.
    await act(b, { type: 'skipBreak' }, T0 + 26 * MIN)
    expect(stored(storage).records).toHaveLength(1)
    expect(stored(storage).timer).toEqual({ phase: 'focus', session: null, completedFocusCount: 1 })
  })

  it('repairs a lost update that arrives through a storage event', async () => {
    const storage = new MemoryStorage()
    const lock = sharedLock()
    const a = tab(storage, 'a', lock)
    const b = tab(storage, 'b', lock)
    await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    const bStart = b.receive(storage.data.get(KEY) ?? null)
    expect(bStart?.snapshot.timer.session?.id).toBe('s1')

    // a credits s1; then a stale write lacking it lands, e.g. from a slow cross-process propagation.
    await act(a, { type: 'reconcile' }, T0 + 25 * MIN)
    const stale = { ...bStart!.snapshot, revision: 5, writer: 'b', timer: { ...bStart!.snapshot.timer, session: null } }
    storage.data.set(KEY, encodeSnapshot(stale))

    const seen = a.receive(storage.data.get(KEY) ?? null)
    expect(seen?.needsHeal).toBe(true)
    expect(a.savedRecordIds.has('s1')).toBe(false)
    await a.transact((latest) => ({ snapshot: latest, changed: false, value: null }))
    expect(stored(storage).records.map((r) => r.sessionId)).toEqual(['s1'])
    expect(a.savedRecordIds.has('s1')).toBe(true)
  })

  it('shows saved data read-only when the Web Locks API is missing', async () => {
    expect(createLock('x', null)).toBeNull()
    const storage = new MemoryStorage()
    await act(tab(storage, 'a'), { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    const before = storage.data.get(KEY)

    const store = tab(storage, 'b', null)
    expect(store.status).toEqual({ persistence: 'read-only', notice: { kind: 'no-locks' } })
    expect(store.snapshot.timer.session?.id).toBe('s1')
    const commit = await act(store, { type: 'end' }, T0 + MIN)
    expect(commit.saved).toBe(false)
    expect(storage.data.get(KEY)).toBe(before)
  })
})

describe('SnapshotStore recovery', () => {
  it('reports failed writes, keeps progress in memory, and saves it once storage recovers', async () => {
    const storage = new MemoryStorage()
    const store = tab(storage, 'a')
    storage.failWrites = true
    const failed = await act(store, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    expect(failed.saved).toBe(false)
    expect(failed.error).toMatch(/QuotaExceededError/)
    expect(store.snapshot.timer.session?.id).toBe('s1')

    storage.failWrites = false
    const retried = await act(store, { type: 'reconcile' }, T0 + MIN)
    expect(retried.saved).toBe(true)
    expect(stored(storage).timer.session?.id).toBe('s1')
  })

  it('backs up unreadable data before replacing it', async () => {
    const storage = new MemoryStorage()
    storage.data.set(KEY, '{"version": 2, broken')
    const store = tab(storage, 'a')
    expect(store.status.notice).toMatchObject({ kind: 'unreadable', backupKey: `${KEY}:backup:${T0}` })
    expect(storage.data.get(`${KEY}:backup:${T0}`)).toBe('{"version": 2, broken')

    await act(store, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    expect(stored(storage).timer.session?.id).toBe('s1')
    expect([...storage.data.keys()].filter((k) => k.includes('backup'))).toHaveLength(1)
  })

  it('leaves unreadable data untouched when no backup can be made', async () => {
    const storage = new MemoryStorage()
    storage.data.set(KEY, 'garbage')
    storage.failWrites = true
    const store = tab(storage, 'a')
    storage.failWrites = false
    expect(store.status).toMatchObject({ persistence: 'memory-only', notice: { kind: 'unreadable', backupKey: null } })
    await act(store, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    expect(storage.data.get(KEY)).toBe('garbage')
  })

  it('stops writing when data turns unreadable mid-session and cannot be backed up', async () => {
    const storage = new MemoryStorage()
    const store = tab(storage, 'a')
    await act(store, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    storage.data.set(KEY, 'corrupted by something else')
    storage.failWrites = true
    const commit = await act(store, { type: 'pause' }, T0 + MIN)
    storage.failWrites = false

    expect(commit.saved).toBe(false)
    expect(store.status).toMatchObject({ persistence: 'memory-only', notice: { kind: 'unreadable', backupKey: null } })
    await act(store, { type: 'resume' }, T0 + 2 * MIN)
    expect(storage.data.get(KEY)).toBe('corrupted by something else')
  })

  it('restores a running timer saved before session time zones were recorded', () => {
    const storage = new MemoryStorage()
    const v1 = {
      version: 1, revision: 4, writer: 'old',
      settings: { durationsMinutes: { focus: 25, shortBreak: 5, longBreak: 15 }, soundEnabled: true },
      timer: { phase: 'focus', completedFocusCount: 0, session: { status: 'running', id: 's1', durationMs: 25 * MIN, deadline: T0 + 25 * MIN } },
      completions: [],
    }
    storage.data.set(KEY, JSON.stringify(v1))
    const store = tab(storage, 'a')
    expect(store.status).toEqual({ persistence: 'saved', notice: null })
    expect(store.snapshot.timer.session).toMatchObject({
      status: 'running', id: 's1', durationMs: 25 * MIN, deadline: T0 + 25 * MIN, timeZone: 'Europe/Berlin', startedAt: null, step: null,
    })
  })

  it('repairs partially invalid data and keeps the original as a backup', () => {
    const storage = new MemoryStorage()
    const raw = { version: 2, revision: 3, writer: 'x', settings: { durationsMinutes: { focus: 30, shortBreak: 5, longBreak: 15 }, soundEnabled: 'yes' }, timer: { phase: 'focus', session: null, completedFocusCount: 0 }, completions: [] }
    storage.data.set(KEY, JSON.stringify(raw))
    const store = tab(storage, 'a')
    expect(store.snapshot.settings).toEqual({ durationsMinutes: { focus: 30, shortBreak: 5, longBreak: 15 }, soundEnabled: false, tideSoundEnabled: false, motionEnabled: true, encouragementEnabled: true, sceneVarietyEnabled: true })
    expect(store.status.notice).toEqual({ kind: 'repaired', fields: ['settings.soundEnabled'], backupKey: `${KEY}:backup:${T0}` })
  })

  it('never overwrites data from a newer app version', async () => {
    const storage = new MemoryStorage()
    storage.data.set(KEY, '{"version": 99, "future": true}')
    const store = tab(storage, 'a')
    expect(store.status).toEqual({ persistence: 'read-only', notice: { kind: 'newer', version: 99 } })
    const commit = await act(store, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    expect(commit.saved).toBe(false)
    expect(storage.data.get(KEY)).toBe('{"version": 99, "future": true}')
  })

  it('runs in memory when storage is blocked', async () => {
    const storage = new MemoryStorage()
    storage.failReads = true
    const store = tab(storage, 'a')
    expect(store.status).toEqual({ persistence: 'memory-only', notice: { kind: 'unavailable' } })
    expect((await act(store, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)).saved).toBe(false)
    expect(tab(null, 'b').status.persistence).toBe('memory-only')
  })
})

describe('durable early ends and recovery', () => {
  it('confirms only the rows on disk across a failed write, retry and read-only reload', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'a')
    await act(a, { type: 'start', sessionId: 'first', timeZone: 'UTC' }, T0)
    await act(a, { type: 'end', sessionId: 'first' }, T0)
    await act(a, { type: 'start', sessionId: 'pending', timeZone: 'UTC' }, T0)
    const previousWrite = storage.getItem(KEY)
    storage.failWrites = true
    await act(a, { type: 'end', sessionId: 'pending' }, T0 + 20_000)
    expect(a.snapshot.records).toHaveLength(2)
    expect([...a.savedRecordIds]).toEqual(['first'])
    a.receive(previousWrite)
    expect([...a.savedRecordIds]).toEqual(['first'])
    storage.failWrites = false
    await act(a, { type: 'reconcile' }, T0 + MIN)
    a.receive(previousWrite)
    expect([...a.savedRecordIds]).toEqual(['first', 'pending'])
    expect([...tab(storage, 'no-locks', null).savedRecordIds]).toEqual(['first', 'pending'])
  })

  it('adopts the durable end time and never uses a previous generation as proof', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'z')
    await act(a, { type: 'start', sessionId: 'session', timeZone: 'UTC' }, T0)
    const b = tab(storage, 'b')
    storage.failWrites = true
    await act(a, { type: 'end', sessionId: 'session' }, T0 + 10_000)
    storage.failWrites = false
    await act(b, { type: 'end', sessionId: 'session' }, T0 + 20_000)
    const endInOtherTab = storage.getItem(KEY)
    a.receive(endInOtherTab)
    expect(a.snapshot.records[0]?.elapsedMs).toBe(20_000)
    expect(a.savedRecordIds.has('session')).toBe(true)

    const replaced = { ...a.snapshot, datasetGeneration: 1 }
    a.receive(encodeSnapshot(replaced))
    a.receive(endInOtherTab)
    expect(a.snapshot.datasetGeneration).toBe(1)
    expect(a.savedRecordIds.has('session')).toBe(true)
  })

  it('gives memory-only records no durable status', async () => {
    const a = tab(null, 'a')
    await act(a, { type: 'start', sessionId: 'memory', timeZone: 'UTC' }, T0)
    await act(a, { type: 'end', sessionId: 'memory' }, T0 + 20_000)
    expect(a.snapshot.records).toHaveLength(1)
    expect(a.savedRecordIds.size).toBe(0)
  })

  it('recovers a running deadline without needing any unload event', async () => {
    const storage = new MemoryStorage()
    const original = tab(storage, 'a')
    await act(original, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    const bytes = storage.data.get(KEY)
    const recovered = tab(storage, 'b')
    await act(recovered, { type: 'reconcile' }, T0 + 10 * MIN)
    expect(recovered.snapshot.timer.session).toMatchObject({ id: 's1', deadline: T0 + 25 * MIN })
    expect(recovered.snapshot.participations).toHaveLength(1)
    expect(recovered.snapshot.records).toHaveLength(0)
    expect(storage.data.get(KEY)).toBe(bytes)
  })
  it('keeps a pause through a long absence, then records only the running time', async () => {
    const storage = new MemoryStorage()
    const original = tab(storage, 'a')
    await act(original, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    await act(original, { type: 'pause', sessionId: 's1' }, T0 + 8 * MIN)
    const recovered = tab(storage, 'b')
    await act(recovered, { type: 'reconcile' }, T0 + 1000 * MIN)
    expect(recovered.snapshot.timer.session?.status).toBe('paused')
    await act(recovered, { type: 'resume', sessionId: 's1' }, T0 + 1000 * MIN)
    await act(recovered, { type: 'end', sessionId: 's1' }, T0 + 1002 * MIN)
    expect(tab(storage, 'c').snapshot.records[0]?.elapsedMs).toBe(10 * MIN)
  })
  it('records a zero-duration early end durably', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'a')
    await act(a, { type: 'start', sessionId: 'zero', timeZone: 'UTC' }, T0)
    await act(a, { type: 'end', sessionId: 'zero' }, T0)
    expect(tab(storage, 'reloaded').snapshot.records[0]).toMatchObject({ sessionId: 'zero', elapsedMs: 0, endReason: 'manual' })
  })
  it('retries a failed early-end save using the same ID and original elapsed time', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'a')
    await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    storage.failWrites = true
    const failed = await act(a, { type: 'end', sessionId: 's1' }, T0 + 1000)
    expect(failed.saved).toBe(false)
    expect(a.snapshot.records[0]?.elapsedMs).toBe(1000)
    storage.failWrites = false
    const retry = await act(a, { type: 'reconcile' }, T0 + 30 * MIN)
    expect(retry.saved).toBe(true)
    expect(tab(storage, 'b').snapshot.records).toHaveLength(1)
    expect(stored(storage).records[0]?.elapsedMs).toBe(1000)
    expect(stored(storage).timer.completedFocusCount).toBe(0)
  })
  it('serializes simultaneous early ends in two tabs without duplicate entries', async () => {
    const storage = new MemoryStorage()
    const lock = sharedLock()
    const a = tab(storage, 'a', lock)
    const b = tab(storage, 'b', lock)
    await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    await Promise.all([
      act(a, { type: 'end', sessionId: 's1' }, T0 + 20_000),
      act(b, { type: 'end', sessionId: 's1' }, T0 + 20_000),
    ])
    expect(stored(storage).records).toHaveLength(1)
    expect(stored(storage).participations).toHaveLength(1)
    expect(stored(storage).records[0]?.elapsedMs).toBe(20_000)
  })
  it('keeps concurrent wave and chime preferences through a duration reset and reload', async () => {
    const storage = new MemoryStorage(), lock = sharedLock()
    const a = tab(storage, 'a', lock), b = tab(storage, 'b', lock)
    await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    const timer = stored(storage).timer
    await Promise.all([
      act(a, { type: 'updateSettings', patch: { soundEnabled: true } }, T0 + 1000),
      act(b, { type: 'updateSettings', patch: { tideSoundEnabled: true } }, T0 + 1000),
    ])
    await act(a, { type: 'resetDurations' }, T0 + 2000)
    const reopened = tab(storage, 'c', lock)
    expect(reopened.snapshot.settings).toMatchObject({ soundEnabled: true, tideSoundEnabled: true })
    expect(reopened.snapshot.timer).toEqual(timer)
  })

  it('keeps a concurrent field patch while another tab ends', async () => {
    const storage = new MemoryStorage()
    const lock = sharedLock()
    const a = tab(storage, 'a', lock)
    const b = tab(storage, 'b', lock)
    await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    await Promise.all([
      act(a, { type: 'end', sessionId: 's1' }, T0 + 20_000),
      act(b, { type: 'updateSettings', patch: { soundEnabled: false } }, T0 + 20_000),
    ])
    expect(stored(storage).records).toHaveLength(1)
    expect(stored(storage).settings.soundEnabled).toBe(false)
  })
  it('does not write over unknown data when reading the latest snapshot fails', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'a')
    await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
    const bytes = storage.data.get(KEY)
    storage.failReads = true
    const failed = await act(a, { type: 'end', sessionId: 's1' }, T0 + 1000)
    expect(failed.saved).toBe(false)
    expect(storage.data.get(KEY)).toBe(bytes)
    storage.failReads = false
    await act(a, { type: 'reconcile' }, T0 + 2000)
    expect(stored(storage).records[0]?.elapsedMs).toBe(1000)
  })
  it('persists an upgrade even when reopening has no timer transition to perform', async () => {
    const storage = new MemoryStorage()
    storage.data.set(KEY, JSON.stringify({ version: 2, revision: 5, writer: 'legacy',
      settings: { durationsMinutes: { focus: 25, shortBreak: 5, longBreak: 15 }, soundEnabled: false },
      timer: { phase: 'focus', session: null, completedFocusCount: 1 },
      completions: [{ sessionId: 'old-focus', completedAt: T0, dateKey: utcKey(T0), focusMs: 25 * MIN }],
    }))
    const upgraded = tab(storage, 'new')
    expect(upgraded.savedRecordIds.has('old-focus')).toBe(true)
    await act(upgraded, { type: 'reconcile' }, T0)
    expect(stored(storage).version).toBe(SNAPSHOT_VERSION)
    expect(stored(storage).settings.soundEnabled).toBe(false)
    expect(tab(storage, 'reload').savedRecordIds.has('old-focus')).toBe(true)
  })
  it('prevents a stale tab from reviving older-generation data on its next action', async () => {
    const storage = new MemoryStorage()
    const a = tab(storage, 'stale')
    await act(a, { type: 'start', sessionId: 'old', timeZone: 'UTC' }, T0)
    const replaced: AppSnapshot = { ...a.snapshot, datasetGeneration: 1, revision: 2,
      timer: { phase: 'focus', session: null, completedFocusCount: 0 }, records: [], participations: [],
    }
    storage.data.set(KEY, encodeSnapshot(replaced))
    await act(a, { type: 'end', sessionId: 'old' }, T0 + MIN)
    expect(stored(storage).records).toEqual([])
    expect(a.snapshot.timer.session).toBeNull()
    expect(a.snapshot.participations).toEqual([])
  })
})

it('protects partially corrupted raw data that appears after a tab was opened', async () => {
  const storage = new MemoryStorage()
  const a = tab(storage, 'a')
  await act(a, { type: 'start', sessionId: 's1', timeZone: 'UTC' }, T0)
  const corrupt = JSON.stringify({ ...stored(storage), settings: { ...stored(storage).settings, soundEnabled: 'bad' } })
  storage.data.set(KEY, corrupt)
  await act(a, { type: 'pause', sessionId: 's1' }, T0 + MIN)
  expect(storage.data.get(`${KEY}:backup:${T0}`)).toBe(corrupt)
  expect(a.status.notice?.kind).toBe('repaired')
})
