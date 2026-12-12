import { useEffect, useLayoutEffect, useState } from 'react'
import { onAppHide } from '../adapters/lifecycle'
import type { SurfStatus, TideSound } from '../adapters/tide-sound'
import type { SettingsForm } from './useSettingsForm'
import type { TimerView } from './useViews'

export function useTideSound(player: TideSound, timer: TimerView, pending: boolean, visible: boolean, form: SettingsForm) {
  const [status, setStatus] = useState<SurfStatus>('off')
  const { sessionId, tide } = timer
  const elapsed = tide?.elapsedMs
  const enabled = form.tideSoundEnabled
  const running = timer.status === 'running'

  useEffect(() => {
    const hide = () => { player.release(true); setStatus('off') }
    const unsubscribe = onAppHide(hide)
    return () => { unsubscribe(); player.release(true) }
  }, [player])

  useLayoutEffect(() => {
    // A local start/resume can be awaiting its transaction with audio already unlocked.
    if (pending) return
    if (!enabled || !running || !sessionId || elapsed === undefined) {
      player.release()
      setStatus('off')
    } else {
      setStatus(player.sync(sessionId, elapsed, visible))
    }
  }, [enabled, running, sessionId, elapsed, visible, pending, player])

  function setEnabled(on: boolean) {
    if (on && sessionId && tide && running) {
      player.arm(sessionId)
      setStatus('starting')
    }
    if (!on) {
      player.release()
      setStatus('off')
    }
    if (on !== enabled) form.setTideSoundEnabled(on)
  }

  return { status, setEnabled, toggle: () => setEnabled(status !== 'playing' && status !== 'starting') }
}
