import type { SavedQuote } from '../contracts/favorites'
import type { ReadingBinding, ReadingMemory } from './reading-story'

export type Phase = 'focus' | 'shortBreak' | 'longBreak'

export const PHASES: readonly Phase[] = ['focus', 'shortBreak', 'longBreak']

/** Local calendar date, `YYYY-MM-DD`. Resolved once by an adapter and stored as-is. */
export type DateKey = string

export interface Settings {
  durationsMinutes: Record<Phase, number>
  soundEnabled: boolean
  /** Waves during tide breathing are independent of the completion chime. */
  tideSoundEnabled: boolean
  /** The system's reduced-motion preference always takes priority. */
  motionEnabled: boolean
  /** Encouragement after start/pause/end and similar events. Explicit requests stay available. */
  encouragementEnabled: boolean
  /** Scene art may be hidden without changing timing or the saved scene choice. */
  sceneVarietyEnabled: boolean
}

export type FocusSceneId = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7' | 'F8'
export type RestSceneId = 'R1' | 'R2' | 'R3'
export type SceneId = FocusSceneId | RestSceneId
export interface SceneAssignment { sceneId: SceneId; ordinal: number; selectionVersion: 1 | 2 }
export interface SceneRotation { ordinal: number; cycle: number; remaining: SceneId[]; last: SceneId | null }
export interface SceneUnlock { sceneId: FocusSceneId; unlockedAt: number; bySessionId: string; ruleVersion: number }
export interface SceneEnding { sessionId: string; phase: 'focus' | 'rest'; scene: SceneAssignment; elapsedMs: number; endedAt: number }
export interface SceneState {
  focus: SceneRotation
  rest: SceneRotation
  /** Inert v5 history, preserved for compatibility. Never gates access or creates grants. */
  unlocked: SceneUnlock[]
  /** Inert v5 history; new selections do not append here. */
  introduced: FocusSceneId[]
  /** Inert v5 notice history; no new claims or announcements are issued. */
  announced: FocusSceneId[]
  lastEnded: SceneEnding | null
}

/**
 * A started session. Only explicit timing edits change its planned total.
 * Running sessions are deadline-based; paused
 * sessions hold the remaining time. `timeZone` is the IANA zone at start,
 * used to date the completion even if the device travels.
 */
export type Session = {
  id: string
  durationMs: number
  /** Captured on the first timing edit. Before then durationMs is the original plan. */
  initialDurationMs?: number
  /** Clock position revision for conditional edits, zero until the first change. */
  timingRevision?: number
  timeZone: string
  /** Unknown for sessions created before schema v3; never inferred from a deadline. */
  startedAt: number | null
  /** Optional small step named at start. Never scored; null when left empty. */
  step: string | null
  /** Absent only for old records/sessions with no historical scene assignment. */
  scene?: SceneAssignment
  /** Bound when this particular reading activity starts. */
  reading?: ReadingBinding
} & (
  | { status: 'running'; deadline: number; runStartRemainingMs?: number }
  | { status: 'paused'; remainingMs: number }
)

export interface TimerState {
  /** Phase of the active session, or the phase waiting to be started. */
  phase: Phase
  session: Session | null
  /** Completed focus sessions; drives long-break cadence and is never reset. */
  completedFocusCount: number
}

/** Accounting source of truth. Manual and deadline endings have equal standing. */
export interface FocusRecord {
  sessionId: string
  startedAt: number | null
  /** Deadline for expiry; action instant for a manual end. */
  endedAt: number
  dateKey: DateKey
  targetMs: number
  /** Absent if the starting target was never adjusted. targetMs is the final plan. */
  initialDurationMs?: number
  elapsedMs: number
  endReason: 'deadline' | 'manual'
  source: 'native' | 'legacy'
  /** The session's optional small step, copied when it ended. */
  step: string | null
  scene?: SceneAssignment
  reading?: ReadingMemory
}

/** An ended rest. v9 only retained the latest ending, without its date key, kind or reason. */
export interface RestMemory {
  sessionId: string
  endedAt: number
  elapsedMs: number
  dateKey: DateKey | null
  phase: 'shortBreak' | 'longBreak' | null
  endReason: 'deadline' | 'manual' | null
  sceneId: RestSceneId | null
  /** Both plans are preserved when this rest was adjusted, without inventing legacy plans. */
  initialDurationMs?: number
  targetMs?: number
}

/** One entry at start, independent of duration and full-completion cadence. */
export interface ParticipationRecord {
  sessionId: string
  participatedAt: number | null
  /** Null for a migrated active session whose original start is unknown. */
  dateKey: DateKey | null
  source: 'native' | 'legacy-completion' | 'legacy-active'
}

/**
 * A captured thought. Text is optional: an empty marker is valid. Within one
 * dataset generation, the copy with the higher `rev` wins a merge; at equal
 * `rev` a deletion wins, so a stale tab cannot resurrect a deleted thought.
 */
export interface Thought {
  id: string
  createdAt: number
  dateKey: DateKey
  /** Focus session it was captured during; null for a standalone thought (including rest). */
  sessionId: string | null
  text: string
  status: 'open' | 'putAway'
  rev: number
  /** Deletion marker. Text is kept briefly for undo, then cleared; the marker remains. */
  deletedAt: number | null
}

/** Unsent thought text, persisted so it survives closing the panel or the page. */
export interface ThoughtDraft {
  /** Stable editor identity. A new entry uses this as its eventual thought ID. */
  id: string
  /** Thought the text will be saved to; null creates a new thought. */
  thoughtId: string | null
  baseRev: number | null
  sessionId: string | null
  timeZone: string
  /** Frozen on first nonblank input. Legacy new drafts have no known creation instant. */
  createdAt: number | null
  dateKey: DateKey | null
  text: string
}

export interface AppSnapshot {
  version: number
  /** Incremented on every persisted write; used to order snapshots across tabs. */
  revision: number
  /** Id of the tab that wrote this revision; breaks revision ties. */
  writer: string
  /** Replacement/clear will advance this under the same lock; older sets never merge back. */
  datasetGeneration: number
  settings: Settings
  timer: TimerState
  /** Deadline-ended focus whose automatic break suggestion is still pending. Explicit preparation clears it. */
  restSuggestionSessionId: string | null
  /** At most one factual rest ending for confirmation/retry, independent of artwork. */
  lastRestEnd: { sessionId: string; endedAt: number; elapsedMs: number } | null
  restMemories: RestMemory[]
  records: FocusRecord[]
  participations: ParticipationRecord[]
  /** Last explicitly chosen one-off focus length. Separate from the configured default. */
  lastFocusMinutes: number | null
  /** Invalidates a tentative duration even if resetting returns the same numeric default. */
  focusDefaultsRevision: number
  thoughts: Thought[]
  thoughtDraft: ThoughtDraft | null
  /** Compare-and-swap token for the single recoverable draft, including after clearing it. */
  draftStamp: string | null
  scenes: SceneState
  /** Quote snapshots and cancellation markers; never a story/scene ownership ledger. */
  quoteFavorites: SavedQuote[]
}
