import type { SceneId } from './types'
import type { ReadingSceneView } from './presentation'
import { sampleFoodPose } from './scene-food-rig'
import { drawWandArm } from './scene-wand-arm'
import { palmArc, roundedReach } from './scene-reach'
import { readingTurnWindow } from './scene-playback'

export interface ScenePoint { x: number; y: number }
/** Five connected cubic curves. Every named pose keeps the same shoulder root. */
export interface SceneArm { points: readonly number[]; palm: ScenePoint }
export type SceneActionKind = 'idle' | 'open' | 'beat' | 'ending'
export interface ScenePoseInput {
  id: SceneId
  reading?: ReadingSceneView | undefined
  status?: 'running' | 'paused' | 'ended'
  progress: number
  /** Local handling cursor; distinct from factual completed progress. */
  activityProgress?: number
  actionKind?: SceneActionKind
  actionProgress?: number
  /** Previous local action cursor captured when an ending interrupts it. */
  endingFromActionProgress?: number
  beatIndex?: number
  staticOnly?: boolean
  touchKind?: 'pat' | 'squish' | 'high-five' | null
}
export interface SceneContact { name: string; hand: ScenePoint; prop: ScenePoint; active: boolean }
export interface SceneObject { x: number; y: number; angle: number }
/** Where the face rests while focusing: toward the work, with the eyelids a little lowered. */
export interface FocusAttention { x: number; y: number; tilt: number; lid: number }
export interface ScenePoseFrame {
  id: SceneId
  progress: number
  action: number
  body: { x: number; y: number; lean: number }
  attention: FocusAttention
  /** The one arm that may make a small rigid adjustment; null keeps both arms exactly as placed. */
  flipperArm: 'left' | 'right' | null
  left: SceneArm
  right: SceneArm
  cup: SceneObject & { scale: number; held: number; liquid: number }
  kettle: SceneObject & { grip: ScenePoint; spout: ScenePoint; pour: number }
  book: {
    turn: number; close: number; ribbon: number; corner: ScenePoint; coverEdge: ScenePoint; coverFront: ScenePoint
    reading?: ReadingSceneView | undefined; pageLift: number; ticketPosition: number
  }
  boat: { fold: number; transfer: number; x: number; y: number; scale: number; left: ScenePoint; right: ScenePoint }
  wand: SceneObject & { ring: ScenePoint; breath: number; bubbles: readonly { x: number; y: number; radius: number; travel: number }[] }
  blocks: readonly SceneObject[]
  flag: SceneObject
  /** Shares of each ingredient still in its bowl and in the pot; each pair always adds up to one. */
  food: { greensLeft: number; extrasLeft: number; potGreens: number; potExtras: number; simmer: number; mix: number; leftBowl: SceneObject; rightBowl: SceneObject; leftLip: ScenePoint; rightLip: ScenePoint; spoon: ScenePoint; tip: ScenePoint; leftHeld: number; rightHeld: number; stirHeld: number }
  stretch: number
  gaze: ScenePoint
  touched: boolean
  contacts: readonly SceneContact[]
}
const clamp = (v: number) => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0
const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const sceneSmooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t) }
const span = (p: number, a: number, b: number) => sceneSmooth((p - a) / (b - a))
export const SIMPLE_GESTURE_PHASE_MS = Object.freeze({ anticipation:160, action:640, settle:320 })
/** The normalized 1,120 ms gesture has zero endpoint velocity at each phase. */
export function simpleGesturePulse(progress:number):number {
  const t=clamp(progress),{anticipation,action,settle}=SIMPLE_GESTURE_PHASE_MS,total=anticipation+action+settle
  const first=anticipation/total,second=(anticipation+action)/total
  if(t<=first)return .04*sceneSmooth(t/first)
  if(t<=second)return .04+.96*sceneSmooth((t-first)/(second-first))
  return 1-sceneSmooth((t-second)/(1-second))
}
export const NO_ATTENTION: FocusAttention = Object.freeze({ x: 0, y: 0, tilt: 0, lid: 1 })
/** The drawing without an activity has nothing to look at but its own quiet work, just below. */
export const PLAIN_FOCUS_ATTENTION: FocusAttention = Object.freeze({ x: 0, y: 2, tilt: 0, lid: .92 })
// Stargazing already looks up through its own gaze and lean, so it keeps its eyes wide.
const FOCUS_ATTENTION: Readonly<Record<string, FocusAttention>> = {
  F1: { x: 0, y: 2.2, tilt: .6, lid: .92 }, F2: { x: -1.6, y: 1.6, tilt: -1.6, lid: .92 },
  F3: { x: .4, y: 2.4, tilt: .8, lid: .9 }, F4: { x: -.8, y: .8, tilt: -1, lid: .92 },
  F5: { x: 1, y: 0, tilt: .8, lid: .96 }, F6: { x: 1.4, y: 2, tilt: 1.2, lid: .92 },
  F7: { x: -1.6, y: 1.8, tilt: -1.4, lid: .92 }, F8: { x: -.6, y: -.8, tilt: -1, lid: 1 },
}
/** Measured on the drawing: these arms stay clear of every item through the whole gesture. */
const FLIPPER_ARM: Readonly<Record<string, 'left' | 'right'>> = { F2: 'right', F5: 'left', F8: 'right' }
const FACE_CENTRE = { x: 120, y: 100 }, EYE_LINE = 94
const fixed = (v: number) => Math.round(v * 1000) / 1000
/** Static placement under the live gestures; shown unchanged with motion off. */
export function focusAttentionTransforms(a: FocusAttention): { head: string | undefined; eyes: string | undefined } {
  if (a.x === 0 && a.y === 0 && a.tilt === 0 && a.lid === 1) return { head: undefined, eyes: undefined }
  return {
    head: `translate(${a.x} ${a.y}) rotate(${a.tilt} ${FACE_CENTRE.x} ${FACE_CENTRE.y})`,
    eyes: `translate(${fixed(a.x * .6)} ${fixed(a.y * .6)}) translate(${FACE_CENTRE.x} ${EYE_LINE}) scale(1 ${a.lid}) translate(${-FACE_CENTRE.x} ${-EYE_LINE})`,
  }
}
const point = (x: number, y: number): ScenePoint => ({ x, y })
/** The ticket slides along the left fore-edge, from the page corner toward the reader. */
export function bookTicketAnchor(position: number, pageLift = 0): ScenePoint {
  const along = (17 + 11 * position) / 29
  return point(111 + 29 * along, 162 - pageLift + (11 + pageLift) * along)
}

function readingBookHandling(reading: ReadingSceneView, input: ScenePoseInput): number {
  if (reading.stage === 'closed') {
    // A permitted ending may move the ticket and close the book. Recovery uses the still.
    return input.actionKind === 'ending' && !input.staticOnly
      ? mix(.4, 1, clamp(input.actionProgress ?? 0)) : 1
  }
  if (reading.stage === 'open') return 0
  if (reading.stage === 'turn' && !input.staticOnly) {
    // The physical turn lasts a few seconds, even in the longer chapter.
    const { start, length } = readingTurnWindow(reading.variant)
    // The hand and the page ease separately below. Easing the clock as well bunches
    // both motions into the middle of the turn.
    return .4 * clamp((input.progress - start) / length)
  }
  // The spread remains open when the user stays with the last page or ends manually.
  return .4
}
const pointMix = (a: ScenePoint, b: ScenePoint, t: number): ScenePoint => point(mix(a.x, b.x, t), mix(a.y, b.y, t))
const arm = (points: readonly number[], x: number, y: number): SceneArm => ({ points, palm: point(x, y) })
const mirror = (a: SceneArm): SceneArm => ({ points: a.points.map((v, i) => i % 2 === 0 ? 324 - v : v), palm: point(324 - a.palm.x, a.palm.y) })
export function sceneArmPath(a: SceneArm): string {
  const n = (v: number | undefined) => Math.round((v ?? 0) * 1000) / 1000
  let d = `M${n(a.points[0])} ${n(a.points[1])}`
  for (let i = 2; i < a.points.length; i += 6) d += ` C${a.points.slice(i, i + 6).map(n).join(' ')}`
  return `${d} Z`
}
// Deliberately drawn rounded silhouettes, rather than a tube between endpoints.
const restLeft = arm([111,143, 103,143,104,159,116,169, 123,177,135,177,137,170, 139,164,132,162,127,162, 121,161,117,153,117,149, 117,145,116,142,111,143],133,168)
function rotateArm(a: SceneArm, degrees:number):SceneArm {
  const x=a.points[0]??0,y=a.points[1]??0,r=degrees*Math.PI/180,c=Math.cos(r),s=Math.sin(r)
  const rotate=(px:number,py:number)=>point(x+(px-x)*c-(py-y)*s,y+(px-x)*s+(py-y)*c)
  const points:number[]=[]
  for(let i=0;i<a.points.length;i+=2){const q=rotate(a.points[i]??x,a.points[i+1]??y);points.push(q.x,q.y)}
  return {points,palm:rotate(a.palm.x,a.palm.y)}
}
export function transformScenePoint(p: ScenePoint, object: SceneObject): ScenePoint {
  const r = object.angle * Math.PI / 180
  return point(object.x + p.x * Math.cos(r) - p.y * Math.sin(r), object.y + p.x * Math.sin(r) + p.y * Math.cos(r))
}

export const BUBBLE_WAND = { length: 23, ringWidth: 8.5, ringDepth: 5.5, jarX: 196, rimY: 191, rimWidth: 20, rimDepth: 5 } as const
/** The plant's physical rim and table support, shared by the pose and drawing. */
export const PLANT_POT = { x:74, rimY:158, rimWidth:20, rimDepth:5, bodyWidth:18, baseWidth:14, baseY:188, floorY:191 } as const
// Both hands rest on the table as mirror images, with the pot clear of the left arm.
const plantRight = arm([
  213,143,
  221,141.5, 225,151, 223,160,
  221,169, 216,179, 209,184,
  205,187, 200,187, 197.5,184,
  194,180, 200,176, 202.5,171,
  206.5,163, 205,143, 213,143,
], 202,181)
const plantLeft = mirror(plantRight)
const bubbleFlights = [
  { from: 0, to: .4, x: 258, y: 88, radius: 17 },
  { from: .4, to: .75, x: 228, y: 54, radius: 12 },
  { from: .75, to: 1, x: 281, y: 51, radius: 9 },
] as const

// The elbow hangs alongside the belly. The two limb lengths stay constant as
// the forearm folds. A held wand follows the palm through that same arc.
function bubbleArmJoints(reach: number, lift: number) {
  const joint = (base: ScenePoint, length: number, degrees: number) => {
    const angle = degrees * Math.PI / 180
    return point(base.x + length * Math.cos(angle), base.y + length * Math.sin(angle))
  }
  const elbow = joint(point(213,143), 24, mix(93,60,reach) + 9*lift - 4*Math.sin(Math.PI*lift))
  const palm = joint(elbow, 23, mix(172,110,reach) + 77*lift)
  return { elbow, palm }
}

const bubbleGrip = (lift: number): SceneObject => ({
  ...bubbleArmJoints(1,lift).palm,
  angle: mix(48,118,span(lift,.23,.94)),
})
const bubbleLoop = point(0,BUBBLE_WAND.length)
const blowOrigin = transformScenePoint(bubbleLoop,bubbleGrip(1))

function bubblePose(p: number) {
  const flight = bubbleFlights.find(item => p <= item.to) ?? bubbleFlights[2]
  const cycle = clamp((p-flight.from)/(flight.to-flight.from))
  const reach = span(cycle,0,.13) * (1-span(cycle,.86,1))
  const lift = span(cycle,.13,.44) * (1-span(cycle,.63,.86))
  const { elbow, palm } = bubbleArmJoints(reach,lift)
  const grip = bubbleGrip(lift)
  const breath = span(cycle,.44,.49) * (1-span(cycle,.56,.63))
  const bubbles = bubbleFlights.map(({from,to,x,y,radius}) => {
    const phase = clamp((p-from)/(to-from))
    const film = span(phase,.465,.55)
    const travel = span(phase,.53,.96)
    const size = radius * film * mix(.27,1,travel)
    // Once the film detaches, its flight passes above the gripping hand.
    const start = point(blowOrigin.x + radius*.27*film, blowOrigin.y)
    const control = point(238,104)
    const drift = pointMix(pointMix(start,control,travel), pointMix(control,point(x,y),travel), travel)
    return {
      ...drift,
      radius: size, travel,
    }
  })
  return {
    arm: drawWandArm(elbow,palm),
    held: reach === 1,
    gaze: point(1.5 + reach, 1.6*(1-lift)),
    wand: { ...grip, ring: transformScenePoint(bubbleLoop,grip), breath, bubbles },
  }
}
/** The water tray stands to the right of the folding spot, beyond the right palm, so the arm is
 * clear of it at rest and while folding. It is wide enough for the whole boat, stays inside the
 * narrowest screen's view of the room, and stands well back from the table's front edge. */
export const BOAT_TRAY = {x:236,y:181,width:35,depth:6} as const
/** The tray stands a little further back than the folding spot, so the boat rises this far onto it. */
export const BOAT_FLOAT = -2
const BOAT_FOLD_X = 162
/** Where the hand lets go: the bow is over the water and the arm still hangs at a natural length. */
const BOAT_LAUNCH_X = 218
export const SCENE_CUP_SCALE = .72
/** Where the cup waits on its saucer: under the kettle's spout, so water can fall straight in. */
export const TEA_CUP_HOME = {x:122,y:180}
const TEA_CUP_HELD = {x:157,y:175}
const POUR_TILT = 32
// The hand position that puts the tilted spout just above the left of the cup's opening.
const POUR_GRIP = point(88.85,123.24)
export const SCENE_CUP_BASE = {x:-12,y:0}
/** The near wall of the cup, where a palm holds it without hiding behind it. */
export const SCENE_CUP_SIDE = {x:-25,y:-5}
/** How much earlier the tea is made than it used to be, as a share of the session. */
const TEA_LEAD = .53
export const SCENE_CUP_HANDLE = {x:29,y:-9}
export const BLOCK_HEIGHT = 22
/** A block's front face is this wide; its side face adds the depth. */
export const BLOCK_WIDTH = 25
/** The tower stands as far left as the narrowest screen shows, and the step block flush beside it. */
const BLOCK_TOWER_X = 49, BLOCK_STEP_X = BLOCK_TOWER_X + BLOCK_WIDTH
/** Where the blocks stand in the table's depth: well back from its front edge, even at its narrow end. */
export const BLOCK_TABLE_Y = 182
/** The companion sits a little to the right here, so its left arm hangs clear of the blocks. */
const BLOCK_SEAT_X = 52
function cupAnchor(local: ScenePoint, cup: SceneObject & {scale:number}): ScenePoint { return transformScenePoint(point(local.x*cup.scale,local.y*cup.scale),cup) }
const contact = (name: string, hand: ScenePoint, prop: ScenePoint, active = true): SceneContact => ({ name, hand, prop, active })

/** The forearm bends toward the viewer as the cup passes below the shoulder.
 * Lift the handle just clear of the saucer, then lower it the last three units.
 * The empty palm follows the same way back from the handle. */
function drinkHandPath(shoulder: ScenePoint, inner: ScenePoint, outer: ScenePoint, amount: number): ScenePoint {
  if (amount <= 0) return inner
  if (amount >= 1) return outer
  const x = mix(inner.x, outer.x, amount)
  const low = shoulder.y + 31
  if (x < shoulder.x) {
    const inward = (shoulder.x - x) / (shoulder.x - inner.x)
    return point(x, mix(low, inner.y, inward ** 2))
  }
  const outward = (x - shoulder.x) / (outer.x - shoulder.x)
  return point(x, mix(low, outer.y - 3, span(outward,0,.75)) + 3 * span(outward,.75,1))
}

/** A carried block eases between [time, x, bottom] stops. */
function carry(t: number, stops: readonly (readonly [number, number, number])[]): SceneObject {
  let from = stops[0]!, to = from
  for (const next of stops.slice(1)) {
    to = next
    if (t <= next[0]) break
    from = next
  }
  const u = from === to ? 0 : span(t, from[0], to[0])
  return { x: mix(from[1], to[1], u), y: mix(from[2], to[2], u), angle: 0 }
}

/** Pure sampled geometry. All clocks, scheduling, cues and persistence remain outside. */
export function sampleScenePose(input: ScenePoseInput): ScenePoseFrame {
  const progress = clamp(input.progress)
  const p = clamp(input.activityProgress ?? input.progress)
  const a = clamp(input.actionProgress ?? 0)
  const previousAction=clamp(input.endingFromActionProgress??0)
  const previousPulse=simpleGesturePulse(previousAction)
  const pulse = input.actionKind==='ending' ? previousPulse*(1-sceneSmooth(a))
    : input.actionKind && input.actionKind !== 'idle' ? simpleGesturePulse(a) : 0
  let left = restLeft, right = mirror(restLeft)
  const body = { x: 42, y: 38, lean: 0 }
  const contacts: SceneContact[] = []
  const cup = { x: TEA_CUP_HELD.x-1, y: TEA_CUP_HELD.y, angle: 0, scale: SCENE_CUP_SCALE, held: 1, liquid: 1 }
  const kettle = { x: 131, y: 179, angle: 0, grip: point(131,135), spout: point(166,153), pour: 0 }
  const book: ScenePoseFrame['book'] = { turn: 0, close: 0, ribbon: span(p,.66,.74), corner: point(206,161), coverEdge: point(206,161), coverFront: point(214,175), pageLift: 0, ticketPosition: 0 }
  const boat = { fold: p, transfer: span(p,.78,1), x:150, y:0, scale:.71, left: point(135,173), right: point(189,174) }
  let wand: ScenePoseFrame['wand'] = { x: 240, y: 165, angle: 0, ring: point(240,193), breath: 0, bubbles: [] }
  const blocks: SceneObject[] = [{x:64,y:186,angle:0},{x:196,y:186,angle:0},{x:100,y:186,angle:0},{x:100,y:164,angle:0}]
  const flag = { x: 136, y: 184, angle: 0 }
  let food: ScenePoseFrame['food'] = { greensLeft: 1, extrasLeft: 1, potGreens: 0, potExtras: 0, simmer: 0, mix: 0, leftBowl: {x:115,y:183,angle:0}, rightBowl: {x:209,y:183,angle:0}, leftLip: point(130,183), rightLip: point(194,183), spoon: point(187,164), tip: point(169,183), leftHeld: 0, rightHeld: 0, stirHeld: 0 }
  let stretch = 0
  let gaze = point(0,0)
  if (input.id === 'F4') {
    // The tea is made early and the cup is in both hands by 40% of the session, so the arm rests
    // on the kettle only briefly and the long, settled part is the companion holding its tea.
    const t = p + TEA_LEAD
    // Lift first, then tilt. Water only runs once the spout is low enough, and it stops
    // before the kettle levels out, so the stream never hangs from a level kettle.
    const raise = span(t,.58,.625) * (1-span(t,.725,.75))
    const tilt = span(t,.625,.665) * (1-span(t,.705,.735))
    const lift = span(t,.795,.9), support = span(t,.76,.795)
    // Sit facing the tea table with the arms hanging slightly forward, once the kettle is down.
    const gather = span(t,.76,.80)
    // A small lean toward the kettle as it goes down keeps the arm at its usual length.
    const setDown = span(t,.725,.75) * (1-span(t,.76,.795))
    body.x = 42 + 6 * gather - 4 * setDown; body.y = 38 + 2 * gather
    const ls = point(body.x+74,body.y+105), rs = point(body.x+161,body.y+105)
    const handle = point(6.616,-43.4) // just past the middle of the top handle
    // Set down a little further out, so the spout is clear of the arm reaching for the cup.
    const park = span(t,.725,.75)
    const grip = pointMix(point(72-7*park+handle.x,180+handle.y),POUR_GRIP,raise)
    kettle.grip = grip; kettle.angle = POUR_TILT*tilt
    const handleOffset = transformScenePoint(handle,{x:0,y:0,angle:kettle.angle})
    kettle.x = grip.x-handleOffset.x; kettle.y = grip.y-handleOffset.y
    kettle.spout = transformScenePoint(point(47,-30),kettle)
    kettle.pour = span(tilt,.78,.92)
    cup.liquid = span(t,.665,.708)
    // The left palm takes the cup by its near side, in view, and slips under it on the way to
    // the chest; the right hand joins near the end.
    cup.x = mix(TEA_CUP_HOME.x,TEA_CUP_HELD.x,lift); cup.y = mix(TEA_CUP_HOME.y,TEA_CUP_HELD.y,lift)
    cup.held = span(t,.87,.93)
    const under = span(lift,.05,.55)
    const rp = cupAnchor(SCENE_CUP_HANDLE,cup), lp = cupAnchor(pointMix(SCENE_CUP_SIDE,SCENE_CUP_BASE,under),cup)
    // Release the stationary kettle through its near side and come down beside the cup.
    const out = point(88,152), low = point(92,186)
    const a = pointMix(grip,out,support), b = pointMix(out,low,support), c = pointMix(low,lp,support)
    const leftPalm = pointMix(pointMix(a,b,support),pointMix(b,c,support),support)
    // Beside the spout the arm bows toward the body; it relaxes outward as the cup comes up.
    left = roundedReach('left',ls,leftPalm,mix(.60,-.60,support*(1-under)))
    right = roundedReach('right',rs,palmArc(rs,point(rs.x-23,rs.y+29),rp,cup.held))
    if(support===0)contacts.push(contact('kettle-handle',left.palm,kettle.grip))
    if(support===1)contacts.push(contact(under===1?'cup-base':'cup-side',left.palm,lp))
    if(cup.held===1)contacts.push(contact('cup-handle',right.palm,rp))
    gaze.x=-2*(1-lift)
  } else if(input.id==='F3') {
    const reading = input.reading
    const handling = reading ? readingBookHandling(reading, input) : p
    const ls = point(111,143), rs = point(213,143)
    // Hold the raised picture book by its sides so the dog and its hat stay visible.
    const leftRest = reading?.variant === 'hat' ? point(116,174) : point(136, reading ? 162 : 169)
    const rightRest = point(324 - leftRest.x, leftRest.y)
    let leftPalm = leftRest, rightPalm = rightRest
    const turn = reading ? span(handling,.07,.38) : span(handling,.12,.34)
    book.reading = reading
    book.pageLift = reading?.variant === 'hat' ? 9 : 0
    book.turn = reading ? 1 - turn : turn
    // The chapter gives the cover two equal arcs. It slows at the spine for
    // the handoff instead of crossing it at full speed in the brief ending.
    const closeStart = .63, handoff = .79, closeEnd = .95
    book.close = reading
      ? .5 * (span(handling,closeStart,handoff) + span(handling,handoff,closeEnd))
      : span(handling,.815,.957)
    const edge = (fraction: number, rise: number) => point(
      150 + 39 * Math.cos(fraction * Math.PI), 162 - book.pageLift - rise * Math.sin(fraction * Math.PI))
    book.corner = edge(book.turn,5)
    // Thumb near the fore-edge turns a page; it can settle onto its own stack.
    const corner = reading ? edge(1 - Math.min(turn,.22),5) : book.corner
    const pageGrip = point(.74*corner.x+.26*150+16, .74*corner.y+.26*(169-book.pageLift)+8+book.pageLift*.55)
    if (reading) {
      // Let go as the leaf rises, before it could pull the arm across the spine.
      const grasp = span(handling,0,.07) * (1-span(turn,.22,.78))
      leftPalm = palmArc(ls,leftPalm,pageGrip,grasp)
      if (grasp===1) contacts.push(contact('page-corner',leftPalm,pageGrip))
      book.ticketPosition = reading.bookmark === 'next' ? 1 : span(handling,.49,.60)
      const grip = bookTicketAnchor(book.ticketPosition, book.pageLift)
      const hold = span(handling,.40,.49) * (1-span(handling,.60,.69))
      leftPalm = palmArc(ls,leftPalm,grip,hold)
      if (hold===1) contacts.push(contact('bookmark',leftPalm,grip))
    } else {
      const grasp = span(handling,.08,.12) * (1-span(turn,.30,.46))
      rightPalm = palmArc(rs,rightPalm,pageGrip,grasp)
      if(grasp===1)contacts.push(contact('page-corner',rightPalm,pageGrip))
      const ribbon = span(p,.5,.56) * (1-span(p,.68,.74))
      const marker = point(180,167)
      rightPalm = palmArc(rs,rightPalm,marker,ribbon)
      if(ribbon===1)contacts.push(contact('bookmark',rightPalm,marker))
    }

    // The book sits diagonally. The two hands hold opposite corners of the
    // same fore-edge as the cover passes the spine.
    const close = book.close
    book.coverEdge = edge(close,4)
    book.coverFront = point(book.coverEdge.x+29,book.coverEdge.y+11+book.pageLift)
    // At the spine each palm meets its own end of the edge. Approach or release
    // at that fixed point so neither hand chases the other half of the swing.
    const rightGrip = reading && close > .5 ? point(179,169)
      : pointMix(book.coverEdge,book.coverFront,span(close,.1,.5))
    const leftGrip = reading && close < .5 ? point(150,158)
      : pointMix(book.coverEdge,book.coverFront,.76 * (reading ? span(close,.5,1) : span(close,.54,.90)))
    const rightHold = reading ? span(handling,.54,closeStart) * (1-span(handling,handoff,.91))
      : span(handling,.75,.815) * (1-span(close,.50,.57))
    const leftHold = reading ? span(handling,.69,handoff) * (1-span(handling,closeEnd,1))
      : span(close,.40,.50) * (1-span(handling,.957,1))
    rightPalm = palmArc(rs,rightPalm,rightGrip,rightHold)
    leftPalm = palmArc(ls,leftPalm,leftGrip,leftHold)
    left = roundedReach('left',ls,leftPalm); right = roundedReach('right',rs,rightPalm)
    if(rightHold===1)contacts.push(contact('cover-right',right.palm,rightGrip))
    if(leftHold===1)contacts.push(contact('cover-left',left.palm,leftGrip))
  } else if(input.id==='F6') {
    const fold1=span(p,.12,.39),fold2=span(p,.43,.73),t=boat.transfer
    // The hand carries the hull to the tray's near rim and lets go; the water takes it the rest
    // of the way, so the arm never reaches across the tray or rests over it.
    const carry=span(t,.28,.72),glide=span(t,.72,.96)
    const carried=mix(BOAT_FOLD_X,BOAT_LAUNCH_X,carry)
    boat.x=carried+(BOAT_TRAY.x-BOAT_LAUNCH_X)*glide;boat.y=-3*Math.sin(carry*Math.PI)+BOAT_FLOAT*span(carry,.5,1)
    const paperGrip = (x: number, y: number) => point(carried+(x-160)*.71,180+(y-180)*.71+boat.y)
    boat.left=paperGrip(126+fold1*6,170-fold1*8+fold2*8)
    const rightPaper=paperGrip(192-fold1*3-fold2*5,170-fold2*5)
    // Slip one palm under the near corner while the paper is on the table,
    // then release the other before carrying the hull the short way to water.
    boat.right=pointMix(rightPaper,point(carried+29-24*carry,178+boat.y),span(t,0,.15))
    const leftRelease=span(t,.14,.28),rightRelease=span(t,.72,1)
    const ls = point(111,143), rs = point(213,143)
    left = roundedReach('left',ls,palmArc(ls,boat.left,restLeft.palm,leftRelease))
    right = roundedReach('right',rs,palmArc(rs,boat.right,mirror(restLeft).palm,rightRelease))
    contacts.push(contact('paper-left',left.palm,boat.left,leftRelease===0),contact('paper-right',right.palm,boat.right,rightRelease===0))
  } else if(input.id==='R3') {
    const ls = point(111,143), rs = point(213,143)
    const ending = input.status === 'ended'
    const put = ending ? (input.actionKind === 'ending' ? a : 1) : 0
    // The empty hand has almost as far to go back as the cup travels out.
    // Let the cup settle on its saucer for a moment before releasing the handle.
    const lift = .14, land = .65, release = .68
    const travel = span(put,lift,land)
    const sip = ending ? previousPulse : pulse
    cup.x=154; cup.y=169-10*sip; cup.angle=-2*sip || 0
    const heldBase = cupAnchor(SCENE_CUP_BASE,cup)
    const heldHandle = cupAnchor(SCENE_CUP_HANDLE,cup)
    const parked = {x:226,y:176,scale:cup.scale,angle:0}
    if(ending && put>0){
      cup.angle *= 1-span(put,0,lift)
      const handle = drinkHandPath(rs,heldHandle,cupAnchor(SCENE_CUP_HANDLE,parked),travel)
      const offset = cupAnchor(SCENE_CUP_HANDLE,{x:0,y:0,angle:cup.angle,scale:cup.scale})
      cup.x = handle.x-offset.x; cup.y = handle.y-offset.y
      if(travel===1){cup.x=parked.x;cup.y=parked.y;cup.angle=0}
    }
    cup.held = 1-span(put,release,.95)
    const rightHandle = cupAnchor(SCENE_CUP_HANDLE,cup)
    const leftRelease = span(put,0,lift), rightRelease = span(put,release,1)
    left = roundedReach('left',ls,palmArc(ls,heldBase,restLeft.palm,leftRelease))
    right = roundedReach('right',rs,drinkHandPath(rs,mirror(restLeft).palm,rightHandle,1-rightRelease))
    contacts.push(contact('cup-base',left.palm,heldBase,leftRelease===0),contact('cup-handle',right.palm,rightHandle,rightRelease===0))
  } else if(input.id==='F1') {
    const serving = sampleFoodPose(p, left, right, rotateArm)
    left = serving.left
    right = serving.right
    food = serving.food
    gaze = serving.gaze
    contacts.push(...serving.contacts)
  } else if(input.id==='F2') {
    // Both hands rest on the table. Only the eyes turn toward the plant.
    left=plantLeft
    right=plantRight
    if (!input.staticOnly) {
      gaze.x -= 1.5 * pulse
      gaze.y = pulse
    }
  } else if(input.id==='F5') {
    const pose = bubblePose(p)
    right = pose.arm
    // The idle hand mirrors the wand arm's resting shape.
    const idle = bubbleArmJoints(0,0)
    left = mirror(drawWandArm(idle.elbow,idle.palm))
    wand = pose.wand
    gaze = pose.gaze
    contacts.push(contact('wand-handle',right.palm,point(wand.x,wand.y),pose.held))
  } else if(input.id==='F7') {
    // Every block stands to the left of the left arm, so neither arm rests over a block. The
    // flag rides on the block that will top the tower. The hand first nudges the little stack up
    // against the base, then lifts its top block across; the body leans with the reach, so the
    // arm keeps its length.
    const slide=span(p,.14,.28), lifted=span(p,.48,.70)
    const hold1=span(p,.08,.14)*(1-span(p,.28,.34))
    const hold2=span(p,.42,.48)*(1-span(p,.70,.75))
    const reach=span(lifted,.15,.74)*(1-span(p,.70,.75))
    body.x=BLOCK_SEAT_X-5*reach; body.y=27; body.lean=reach?-6*reach:0
    const shoulder=point(body.x+69,body.y+105), rest=point(shoulder.x+22,shoulder.y+25)
    right=roundedReach('right',point(body.x+171,body.y+105),point(body.x+149,body.y+130),.56)
    const tableY=BLOCK_TABLE_Y, onBaseY=tableY-BLOCK_HEIGHT, stepX=mix(BLOCK_STEP_X+6,BLOCK_STEP_X,slide)
    blocks[0]={x:BLOCK_TOWER_X,y:tableY,angle:0}
    blocks[1]={x:222,y:tableY,angle:0}
    blocks[2]={x:stepX,y:tableY,angle:0}
    blocks[3]=carry(lifted,[[0,stepX,onBaseY],[.22,stepX,onBaseY-5],[.74,BLOCK_TOWER_X,onBaseY-5],[1,BLOCK_TOWER_X,onBaseY]])
    flag.x=blocks[3]!.x+10; flag.y=blocks[3]!.y-BLOCK_HEIGHT-3
    // The palm stays beside the blocks rather than over them: it pushes at the seam of the
    // stack, then supports the top block's near side, a little higher as it clears the step.
    const push=point(stepX+BLOCK_WIDTH+11,onBaseY+1), corner=point(blocks[3]!.x+BLOCK_WIDTH+9,blocks[3]!.y-9*span(lifted,.3,.8))
    const [grip,hold]=hold2>0?[corner,hold2] as const:[push,hold1] as const
    // The arms are drawn leaning with the body, so place the palm in the body's own frame.
    const pivot=point(body.x+120,body.y+160)
    const turn=(g:ScenePoint,degrees:number)=>transformScenePoint(point(g.x-pivot.x,g.y-pivot.y),{...pivot,angle:degrees})
    left=roundedReach('left',shoulder,palmArc(shoulder,rest,turn(grip,-body.lean),hold),.56)
    const hand=turn(left.palm,body.lean)
    if(hold1>.999)contacts.push(contact('block-stack',hand,push))
    if(hold2>.999)contacts.push(contact('block-top',hand,corner))
  } else if(input.id==='F8'||input.id==='R2') {
    body.lean=-5;gaze.x=-2;gaze.y=-4
  } else if(input.id==='R1') {
    // Lift into a comfortable V, hold it for a breath, then lower both arms.
    const ending = input.actionKind === 'ending'
    const phase = ending ? previousAction : a
    if (input.actionKind && input.actionKind !== 'idle') {
      stretch = span(phase, 0, .38) * (1 - span(phase, .56, 1))
      if (ending) stretch *= 1 - sceneSmooth(a)
    }
    left = rotateArm(restLeft, 170 * stretch)
    right = mirror(left)
  }
  const attention = input.status !== 'ended' && progress < 1 ? FOCUS_ATTENTION[input.id] ?? NO_ATTENTION : NO_ATTENTION
  const flipperArm = attention === NO_ATTENTION ? null : FLIPPER_ARM[input.id] ?? null
  return {id:input.id,progress,action:pulse,body,attention,flipperArm,left,right,cup,kettle,book,boat,wand,blocks,flag,food,stretch,gaze,touched:!!input.touchKind,contacts}
}
