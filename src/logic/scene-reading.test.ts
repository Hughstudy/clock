import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CompanionScene, ReadingSceneView } from '../contracts/presentation'
import { CompanionSceneArt } from '../components/companion/CompanionSceneArt'
import { sceneMotionSpec } from '../data/scene-motion'
import { bookTicketAnchor, sampleScenePose } from './scene-pose'

const chapter: ReadingSceneView = { variant: 'chapter', bookmark: 'original', stage: 'linger' }
function still(reading?: ReadingSceneView) {
  const scene: CompanionScene = { key: 'test:book', sessionId: 'book', id: 'F3', phase: 'focus', status: 'paused',
    completedProgress: .85, allowBeats: false, cue: null, ending: null, ...(reading && { reading }) }
  return renderToStaticMarkup(createElement(CompanionSceneArt, { scene }))
}

describe('the authored reading activity', () => {
  it('holds the last spread during an extended session and its manual ending', () => {
    for (const status of ['running','paused','ended'] as const) {
      const frame = sampleScenePose({ id: 'F3', progress: 1, status, reading: chapter, actionKind: 'ending', actionProgress: .8 })
      expect(frame.book.close).toBe(0)
      expect(frame.book.ticketPosition).toBe(0)
    }
    expect(sampleScenePose({ id: 'F3', progress: .85 }).book.close).toBeGreaterThan(0)
    expect(still()).not.toContain('data-reading-stage')
    expect(still()).not.toContain('data-scene-part="reading-ticket"')
  })

  it('moves the ticket with the palm and supports the closing cover on the saved result', () => {
    const reading: ReadingSceneView = { ...chapter, stage: 'closed' }
    let moved = false, rotated = false
    for (let i = 0; i <= 100; i++) {
      const frame = sampleScenePose({ id: 'F3', reading, progress: 1, status: 'ended', actionKind: 'ending', actionProgress: i / 100 })
      if (frame.book.ticketPosition > 0 && frame.book.ticketPosition < 1) {
        moved = true
        expect(frame.left.palm.x).toBeCloseTo(bookTicketAnchor(frame.book.ticketPosition).x)
        expect(frame.left.palm.y).toBeCloseTo(bookTicketAnchor(frame.book.ticketPosition).y)
      }
      if (frame.book.close > 0 && frame.book.close < 1) {
        rotated = true
        expect(frame.contacts.some(c => c.active && c.name.startsWith('cover-'))).toBe(true)
      }
    }
    expect(moved && rotated).toBe(true)
    const reloaded = sampleScenePose({ id: 'F3', reading, progress: 1, status: 'ended', staticOnly: true })
    expect(reloaded.book.close).toBe(1)
    expect(reloaded.book.ticketPosition).toBe(1)
  })

  it('passes the cover between the palms smoothly on both the first read and a reread', () => {
    const frames = Math.round(sceneMotionSpec.endingMs.meal * 60 / 1000)
    for (const variant of ['chapter','reread'] as const) {
      const reading: ReadingSceneView = {variant, bookmark: variant === 'chapter' ? 'original' : 'next', stage: 'linger'}
      let previous = sampleScenePose({id:'F3', reading, progress:1, status:'running'})
      const hands = new Set<string>()
      for (let i = 0; i <= frames; i++) {
        const frame = sampleScenePose({id:'F3', reading:{...reading, stage:'closed'}, progress:1,
          status:'ended', actionKind:'ending', actionProgress:i/frames})
        for (const side of ['left','right'] as const) {
          const a = previous[side].palm, b = frame[side].palm
          expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(2)
        }
        expect(frame.book.ticketPosition).toBeGreaterThanOrEqual(previous.book.ticketPosition)
        for (const contact of frame.contacts) if (contact.name.startsWith('cover-')) hands.add(contact.name)
        previous = frame
      }
      expect([...hands]).toEqual(['cover-right','cover-left'])
      expect(previous.book.ticketPosition).toBe(1)
      expect(previous.book.close).toBe(1)
    }
  })

  it('keeps the current ticket in the short story, and gives each still its own illustrated page', () => {
    const reading = { ...chapter, variant: 'hat', bookmark: 'next' } as const
    for (const [stage, part] of [['open','data-cap="worn"'], ['turn','reading-bakery'], ['found','data-cap="carried"']] as const) {
      const markup = still({ ...reading, stage })
      expect(markup).toContain(part)
      expect(markup).toContain('data-bookmark="next"')
      expect(markup).not.toMatch(/<button|tabindex=|aria-live=/)
      // The dog carries the hat as far as x=192 on the raised page.
      const pose = sampleScenePose({id:'F3', reading: {...reading, stage}, progress:.85, staticOnly:true})
      expect(Math.min(...pose.right.points.filter((_,i) => i % 2 === 0))).toBeGreaterThan(192)
    }
  })
})
