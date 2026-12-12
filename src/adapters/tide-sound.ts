import { TIDE_MS } from '../logic/tide'
import { browserAudioContext } from './sound'
import { scheduleSurf } from './tide-wave'

export type SurfStatus = 'off' | 'starting' | 'playing' | 'blocked'

/** Audio permission belongs to the local gesture and session. A restored timer,
 * remote preference or late resume promise cannot open speakers on its own. */
export function createTideSound(getContext = browserAudioContext, schedule = scheduleSurf) {
  let owner: string | null = null
  let context: AudioContext | null = null
  let graph: ReturnType<typeof scheduleSurf> = null
  let status: SurfStatus = 'off'
  let armedAt = 0

  function stop(immediate = false) {
    try { graph?.stop(immediate) } catch { /* Context already closed. */ }
    graph = null
  }

  function release(immediate = false) {
    const previous = context
    const fading = !!graph && !immediate
    owner = null
    context = null
    status = 'off'
    stop(immediate)
    if (!previous) return
    previous.onstatechange = null
    const close = () => {
      try { void previous.close().catch(() => {}) } catch { /* Already unavailable. */ }
    }
    if (fading) setTimeout(close, 120)
    else close()
  }

  // Call before awaiting storage, while Safari still has the initiating gesture.
  function arm(id: string) {
    release()
    owner = id
    status = 'blocked'
    try {
      const Constructor = getContext()
      if (!Constructor) return
      const ctx = new Constructor()
      context = ctx
      status = 'starting'
      armedAt = performance.now()
      ctx.onstatechange = () => {
        if (context === ctx && ctx.state !== 'running' && graph) {
          stop(true)
          status = 'blocked'
        }
      }
      void ctx.resume().catch(() => { if (context === ctx) status = 'blocked' })
    } catch { status = 'blocked' }
  }

  function sync(id: string, elapsedMs: number, visible: boolean): SurfStatus {
    if (owner !== id || elapsedMs >= TIDE_MS) {
      release()
      return 'off'
    }
    if (!visible) {
      stop()
      return 'off'
    }
    if (!context || status === 'blocked') return 'blocked'
    if (context.state !== 'running') {
      if (status === 'starting' && performance.now() - armedAt < 1000) return 'starting'
      stop(true)
      status = 'blocked'
      return status
    }
    try {
      if (graph && Math.abs(graph.position() - elapsedMs) > 350) stop()
      if (!graph) graph = schedule(context, elapsedMs)
      status = graph ? 'playing' : 'off'
    } catch {
      release(true)
      owner = id
      status = 'blocked'
    }
    return status
  }

  return { arm, sync, release }
}

export type TideSound = ReturnType<typeof createTideSound>
