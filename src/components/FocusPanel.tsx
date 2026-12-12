import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useSheetDrag } from '../hooks/useSheetDrag'

/** Position a compact top-layer ruler next to the same digits throughout editing. */
function placeByClock(panel: HTMLDialogElement, anchor: HTMLElement) {
  const viewport = window.visualViewport
  const style = getComputedStyle(panel)
  const inset = (edge: string) => parseFloat(style.getPropertyValue('--safe-' + edge)) || 0
  const left = Math.max(viewport?.offsetLeft ?? 0, inset('left')) + 8
  const right = Math.min((viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth), innerWidth - inset('right')) - 8
  const top = Math.max(viewport?.offsetTop ?? 0, inset('top')) + 8
  const bottom = Math.min((viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight), innerHeight - inset('bottom')) - 8
  const source = anchor.getBoundingClientRect()
  panel.style.maxInlineSize = Math.max(0, right - left) + 'px'
  panel.style.maxBlockSize = Math.max(0, bottom - top) + 'px'
  const width = panel.offsetWidth, height = panel.offsetHeight
  const below = source.bottom + 6
  const above = source.top - 6 - height
  // Prefer the space below the digits. In short windows use the other side; when the
  // keyboard leaves neither side free, clamp the same dialog into the visible area.
  const y = below + height <= bottom || above < top ? below : above
  panel.style.left = Math.max(left, Math.min(right - width, source.left + (source.width - width) / 2)) + 'px'
  panel.style.top = Math.max(top, Math.min(bottom - height, y)) + 'px'
}

/** Keep a small note in a clear strip of the existing room, without reframing the art. */
function placeNote(panel: HTMLDialogElement, anchor: HTMLElement) {
  const viewport = window.visualViewport
  const top = (viewport?.offsetTop ?? 0) + 8
  const bottom = top + (viewport?.height ?? innerHeight) - 16
  const left = (viewport?.offsetLeft ?? 0) + 12
  const right = left + (viewport?.width ?? innerWidth) - 24
  const controls = anchor.closest('.fp-controls') ?? anchor
  const source = controls.getBoundingClientRect()
  const width = Math.min(340, right - left, Math.max(276, source.width))
  const x = Math.max(left, Math.min(right - width, source.left + (source.width - width) / 2))
  panel.style.width = width + 'px'
  panel.style.left = x + 'px'
  const room = anchor.closest('.home')
  const nodes = room?.querySelectorAll('.fp-top, .fp-clock-phase, .fp-digits, .fp-step, .fp-controls, [data-scene-book-trigger], .fp-art [data-part="tuft"], .fp-art [data-focus-rig="eyes"], .fp-art [data-focus-rig="mouth"], .fp-art [data-scene-part="creature"], .fp-art [data-touch-kind="high-five"]') ?? []
  const tabs = room?.closest('.app')?.querySelector('.tab-bar')
  const bounds = [...nodes, ...(tabs ? [tabs] : [])].map(node => node.getBoundingClientRect())
    .filter(rect => rect.width && rect.height && rect.right > x && rect.left < x + width && rect.bottom > top && rect.top < bottom)
    .sort((a, b) => a.top - b.top)
  const spaces: { top: number; bottom: number }[] = []
  let cursor = top
  for (const rect of bounds) {
    if (rect.top - 6 > cursor) spaces.push({ top: cursor, bottom: rect.top - 6 })
    cursor = Math.max(cursor, rect.bottom + 6)
  }
  if (bottom > cursor) spaces.push({ top: cursor, bottom })
  const height = (space: { top: number; bottom: number }) => space.bottom - space.top
  const distance = (space: { top: number; bottom: number }) => Math.max(0, source.top - space.bottom, space.top - source.bottom)
  spaces.sort((a, b) => height(a) >= 190 && height(b) >= 190 ? distance(a) - distance(b) : height(b) - height(a))
  // A software keyboard may leave no clear strip. Keep the editor usable within its
  // visual viewport; the normal, unobstructed room keeps its original geometry.
  const protectedNodes = room?.querySelectorAll('.fp-clock-phase, .fp-digits, .fp-step, .fp-art [data-part="tuft"], .fp-art [data-focus-rig="eyes"], .fp-art [data-focus-rig="mouth"], .fp-art [data-scene-part="creature"], .fp-art [data-touch-kind="high-five"]') ?? []
  const protectedBottom = Math.max(top, ...[...protectedNodes].map(node => node.getBoundingClientRect())
    .filter(rect => rect.width && rect.height && rect.right > x && rect.left < x + width && rect.bottom > top && rect.top < bottom)
    .map(rect => rect.bottom + 8))
  const clockBottom = room?.querySelector('.fp-digits')?.getBoundingClientRect().bottom ?? top
  const fallbackTop = bottom - protectedBottom >= 120 ? protectedBottom : Math.min(bottom - 96, Math.max(top, clockBottom + 8))
  // At enlarged text the remaining clear strip may be too short. Cover the inert
  // controls, not the clock or the companion, and restore the unchanged controls on close.
  const space = spaces.find(candidate => height(candidate) >= 120) ?? { top: Math.max(top, fallbackTop), bottom }
  panel.style.maxHeight = Math.max(0, height(space)) + 'px'
  panel.style.top = Math.max(space.top, Math.min(space.bottom - panel.offsetHeight, source.top - panel.offsetHeight - 8)) + 'px'
}

function revealInPanel(panel: HTMLDialogElement, element: Element | null) {
  const body = panel.querySelector<HTMLElement>('.focus-panel__body')
  if (!(element instanceof HTMLElement) || !body?.contains(element)) return
  const item = element.getBoundingClientRect(), bounds = body.getBoundingClientRect()
  if (item.bottom > bounds.bottom) body.scrollTop += item.bottom - bounds.bottom
  else if (item.top < bounds.top) body.scrollTop += item.top - bounds.top
}

// Native dialogs retarget backdrop clicks to the dialog itself, including its padding.
function outsidePanel(panel: HTMLDialogElement, x: number, y: number) {
  const rect = panel.getBoundingClientRect()
  return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom
}

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  closeLabel?: string
  onBack?: () => void
  timerSummary?: string
  /** Visually hide the heading where the content already names the task. */
  quietTitle?: boolean
  /** Compact preparation ruler or a quiet note; other existing sheets stay unchanged. */
  presentation?: 'standard' | 'ruler' | 'note'
  /** A preparation control can open its task beside itself. Other tasks use a sheet. */
  anchor?: HTMLElement | null
}

/**
 * One task surface. Input, reading and details open as a bottom sheet: a native modal with a
 * grabber, a dimmed page behind it, a close button and a downward drag that both dismiss it. A
 * stray tap on the dimmed page does nothing, so typing is never interrupted by a missed key. It
 * rests on the soft keyboard and scrolls inside itself, so the caret and the actions stay in view.
 * The duration ruler uses the same keyboard and focus handling in a popover anchored to the clock.
 */
export function FocusPanel({ title, onClose, onBack = onClose, timerSummary, children, closeLabel = '返回', quietTitle = false, presentation = 'standard', anchor = null }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const outsidePress = useRef(false)
  const drag = useSheetDrag(ref, onClose, !anchor)
  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel) return
    const viewport = window.visualViewport
    let frame = 0
    const revealFocus = () => {
      revealInPanel(panel, document.activeElement)
    }
    const fit = () => {
      const top = viewport?.offsetTop ?? 0
      const height = viewport?.height ?? window.innerHeight
      const covered = Math.max(0, window.innerHeight - top - height)
      panel.style.setProperty('--keyboard', `${covered}px`)
      panel.dataset.keyboard = String(covered > 80)
      panel.style.setProperty('--visible-top', `${top}px`)
      panel.style.setProperty('--visible-height', `${height}px`)
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(revealFocus)
      if (anchor) {
        if (presentation === 'note') placeNote(panel, anchor)
        else placeByClock(panel, anchor)
      }
    }
    panel.showModal()
    fit()
    panel.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true })
    // Fitting the note can change its own height as the room settles. Apply
    // resize-driven writes after delivery, never inside that same observation.
    let fitFrame = 0
    const observer = new ResizeObserver(presentation === 'note' ? () => {
      if (fitFrame) return
      fitFrame = requestAnimationFrame(() => {
        fitFrame = 0
        fit()
      })
    } : fit)
    // The scene positions the clock after measuring its artwork. Its position can
    // change after rotation or enlarged text without changing the clock's size.
    const sceneLayout = anchor ? new MutationObserver(fit) : null
    if (anchor) {
      observer.observe(anchor)
      observer.observe(panel)
      const home = anchor.closest('.home')
      const scene = home?.querySelector('.fp-scene')
      if (scene) sceneLayout?.observe(scene, { attributes: true, attributeFilter: ['style'] })
      if (home) sceneLayout?.observe(home, { attributes: true, attributeFilter: ['data-layout'] })
      window.addEventListener('scroll', fit)
    }
    const header = panel.querySelector<HTMLElement>('.focus-panel__header')
    if (header) observer.observe(header)
    viewport?.addEventListener('resize', fit)
    viewport?.addEventListener('scroll', fit)
    window.addEventListener('resize', fit)
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(fitFrame)
      observer.disconnect()
      sceneLayout?.disconnect()
      window.removeEventListener('scroll', fit)
      viewport?.removeEventListener('resize', fit)
      viewport?.removeEventListener('scroll', fit)
      window.removeEventListener('resize', fit)
      panel.close()
    }
  }, [anchor, presentation])

  return (
    <dialog ref={ref} className={presentation === 'note' ? 'focus-panel fp-note-surface' : anchor ? 'focus-panel fp-duration-surface' : 'focus-panel'}
      data-layout={presentation === 'note' ? 'note' : anchor ? 'clock' : 'sheet'} data-presentation={presentation} aria-modal="true" aria-labelledby="focus-panel-title"
      onCancel={event => { event.preventDefault(); onBack() }}
      onPointerDown={event => {
        outsidePress.current = presentation === 'ruler' && event.button === 0 && event.target === event.currentTarget &&
          outsidePanel(event.currentTarget, event.clientX, event.clientY)
      }}
      onPointerCancel={() => { outsidePress.current = false }}
      onClick={event => {
        const outside = outsidePress.current
        outsidePress.current = false
        if (outside && event.target === event.currentTarget && outsidePanel(event.currentTarget, event.clientX, event.clientY)) onBack()
      }}
      onFocus={event => revealInPanel(event.currentTarget, event.target)}
      onKeyDown={event => {
        if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onBack(); return }
        if (event.key !== 'Tab') return
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
          .filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0)
        const first = items[0], last = items.at(-1)
        if (!first || !last) return
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }}>
      {presentation === 'ruler' ? <h2 id="focus-panel-title" className="sr-only">{title}</h2> : <header className="focus-panel__header" {...drag}>
        <h2 id="focus-panel-title" className={quietTitle ? 'sr-only' : undefined}>{title}</h2>
        <button type="button" className="pill pill--ghost" aria-label={closeLabel} onClick={onClose}>
          {presentation === 'note' ? <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M6 18 18 6"/></svg> : closeLabel}
        </button>
      </header>}
      {timerSummary && <p className="focus-panel__timer">{timerSummary}</p>}
      <div className="focus-panel__body">{children}</div>
      {presentation === 'ruler' && <button type="button" className="fp-ruler-cancel text-action" onClick={onClose}>{closeLabel}</button>}
    </dialog>
  )
}
