import { describe, expect, it } from 'vitest'
import { BLOCK_HEIGHT, BLOCK_WIDTH, BOAT_FLOAT, BOAT_TRAY, BUBBLE_WAND, PLANT_POT, sampleScenePose, sceneArmPath, simpleGesturePulse, SCENE_CUP_BASE, SCENE_CUP_HANDLE, transformScenePoint, type SceneArm, type ScenePoint } from './scene-pose'
import { achievedSceneLandmark } from './scene-playback'
import { blueCompanionSpec } from '../data/blue-companion'
import { sceneMotionSpec } from '../data/scene-motion'
import type { SceneId } from './types'
const ids:SceneId[]=['F1','F2','F3','F4','F5','F6','F7','F8','R1','R2','R3']
const distance=(a:ScenePoint,b:ScenePoint)=>Math.hypot(a.x-b.x,a.y-b.y)
function sampledOutline(arm:SceneArm){
  const p=arm.points,outline:ScenePoint[]=[];let x=p[0]??0,y=p[1]??0
  outline.push({x,y})
  for(let i=2;i<p.length;i+=6){const x1=p[i]??x,y1=p[i+1]??y,x2=p[i+2]??x,y2=p[i+3]??y,x3=p[i+4]??x,y3=p[i+5]??y
    for(let j=1;j<=12;j++){const t=j/12,s=1-t;outline.push({x:s*s*s*x+3*s*s*t*x1+3*s*t*t*x2+t*t*t*x3,y:s*s*s*y+3*s*s*t*y1+3*s*t*t*y2+t*t*t*y3})}x=x3;y=y3
  }
  return outline
}
function outlineArea(arm:SceneArm){
  const outline = sampledOutline(arm)
  return Math.abs(outline.reduce((sum,a,i)=>{const b=outline[(i+1)%outline.length]!;return sum+a.x*b.y-b.x*a.y},0))/2
}
/** Body-local bounds of a face part, from its path's coordinates. */
function partBox(name:string){
  const n=(blueCompanionSpec.parts[name]?.d.match(/-?\d*\.?\d+/g)??[]).map(Number)
  const xs=n.filter((_,i)=>i%2===0),ys=n.filter((_,i)=>i%2===1)
  return {l:Math.min(...xs),r:Math.max(...xs),t:Math.min(...ys),b:Math.max(...ys)}
}
function inside(poly:readonly ScenePoint[],x:number,y:number){
  let hit=false
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i]!,b=poly[j]!;if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)hit=!hit}
  return hit
}
/** Share of a rectangle's sample points covered by any of the shapes. */
function coverage(box:{l:number;r:number;t:number;b:number},shapes:readonly (readonly ScenePoint[])[]){
  let hit=0,all=0
  for(let x=box.l;x<=box.r;x+=1.5)for(let y=box.t;y<=box.b;y+=1.5){all++;if(shapes.some(s=>inside(s,x,y)))hit++}
  return hit/all
}
function distanceToOutline(point:ScenePoint, arm:SceneArm) {
  const outline = sampledOutline(arm)
  return Math.min(...outline.slice(1).map((end,i) => {
    const start = outline[i]!, dx = end.x-start.x, dy = end.y-start.y
    const lengthSquared = dx*dx+dy*dy
    const t = lengthSquared ? Math.min(1,Math.max(0,((point.x-start.x)*dx+(point.y-start.y)*dy)/lengthSquared)) : 0
    return Math.hypot(point.x-start.x-t*dx, point.y-start.y-t*dy)
  }))
}

describe('sampled scene contact and silhouette',()=>{
  it('uses the 160/640/320 gesture phases with continuous zero-velocity boundaries',()=>{
    expect(simpleGesturePulse(0)).toBe(0)
    expect(simpleGesturePulse(160/1120)).toBeCloseTo(.04,12)
    expect(simpleGesturePulse(800/1120)).toBe(1)
    expect(simpleGesturePulse(1)).toBe(0)
    for(const boundary of [0,160/1120,800/1120,1]){
      const value=simpleGesturePulse(boundary),epsilon=.00001
      for(const side of [-1,1])expect(Math.abs(simpleGesturePulse(boundary+epsilon*side)-value)/epsilon).toBeLessThan(.001)
    }
  })
  it('keeps finite broad arms and anchored shoulders across all intermediate poses',()=>{
    for(const id of ids)for(let i=0;i<=100;i++){
      const progress=i/100,f=sampleScenePose({id,progress,activityProgress:progress,actionKind:'beat',actionProgress:progress})
      expect(JSON.stringify(f),`${id} ${progress}`).not.toMatch(/NaN|Infinity/)
      for(const [side,a] of [['left',f.left],['right',f.right]] as const){
        expect(sceneArmPath(a)).not.toMatch(/NaN|Infinity/)
        expect(a.points.length).toBe(32)
        expect(outlineArea(a),`${id} ${side} area at ${progress}`).toBeGreaterThan(100)
        const shoulderX = id==='F4' ? (side==='left'?74:161) : (side==='left'?69:171)
        expect(distance({x:a.points[0]!,y:a.points[1]!},{x:f.body.x+shoulderX,y:f.body.y+105}),`${id} ${side} shoulder`).toBeLessThan(2)
        expect(distance({x:a.points[0]!,y:a.points[1]!},a.palm),`${id} ${side} reach at ${progress}`).toBeLessThan(90)
      }
    }
  })
  it('preserves cup size and exact scaled/rotated hand contacts',()=>{
    for(const id of ['F4','R3'] as const)for(let i=0;i<=100;i++){
      const f=sampleScenePose({id,progress:i/100,activityProgress:i/100,actionKind:'beat',actionProgress:i/100})
      expect(f.cup.scale).toBe(.72)
      // The palm on the cup's near side slides under it on the way up; these two are fixed anchors.
      for(const c of f.contacts.filter(c=>c.active&&(c.name==='cup-base'||c.name==='cup-handle'))){
        const local=c.name==='cup-base'?SCENE_CUP_BASE:SCENE_CUP_HANDLE
        const actual=transformScenePoint({x:local.x*f.cup.scale,y:local.y*f.cup.scale},f.cup)
        expect(distance(c.hand,actual),`${id} ${c.name} ${i}`).toBeLessThan(.001)
      }
    }
  })
  it('sets the kettle down before the same palm joins the right hand under the cup',()=>{
    const at = (progress:number) => sampleScenePose({id:'F4',progress})
    const parked = at(1).kettle, supportedCup = at(0).cup
    let released = false
    for(let i=0;i<=1000;i++){
      const frame = at(i/1000)
      const grips = new Set(frame.contacts.filter(c=>c.active).map(c=>c.name))
      if(!grips.has('kettle-handle')) released = true
      if(released) {
        expect(grips.has('kettle-handle')).toBe(false)
        expect(frame.kettle).toEqual(parked)
      }
      if(distance(frame.cup,supportedCup)>.0001) expect(grips.has('cup-side')||grips.has('cup-base')||grips.has('cup-handle')).toBe(true)
    }
    const final = at(1)
    expect(final.contacts.map(c=>c.name).sort()).toEqual(['cup-base','cup-handle'])
    expect(final.left.palm).toEqual(transformScenePoint({x:SCENE_CUP_BASE.x*final.cup.scale,y:SCENE_CUP_BASE.y*final.cup.scale},final.cup))
    expect(final.right.palm).toEqual(transformScenePoint({x:SCENE_CUP_HANDLE.x*final.cup.scale,y:SCENE_CUP_HANDLE.y*final.cup.scale},final.cup))
  })
  it('keeps visible grip contacts attached throughout sampled actions',()=>{
    for(const id of ids)for(let i=0;i<=100;i++){
      const f=sampleScenePose({id,progress:i/100,activityProgress:i/100,actionKind:'beat',actionProgress:i/100})
      for(const c of f.contacts.filter(c=>c.active))expect(distance(c.hand,c.prop),`${id} ${c.name} ${i}`).toBeLessThan(.05)
    }
  })
  it('does not jump hands between adjacent handling samples',()=>{
    for(const id of ids){let previous=sampleScenePose({id,progress:0,activityProgress:0})
      for(let i=1;i<=1000;i++){const next=sampleScenePose({id,progress:i/1000,activityProgress:i/1000})
        expect(distance(previous.left.palm,next.left.palm),`${id} left ${i}`).toBeLessThan(4)
        expect(distance(previous.right.palm,next.right.palm),`${id} right ${i}`).toBeLessThan(4)
        previous=next
      }
    }
  })
  it('uses one fixed block inventory and a constant-sized boat through transfer',()=>{
    for(let i=0;i<=100;i++){const p=i/100,blocks=sampleScenePose({id:'F7',progress:p}),boat=sampleScenePose({id:'F6',progress:p})
      expect(blocks.blocks).toHaveLength(4);expect(boat.boat.scale).toBe(.71)
    }
    const end=sampleScenePose({id:'F6',progress:1})
    expect(end.boat.x).toBe(BOAT_TRAY.x);expect(end.boat.y).toBeCloseTo(BOAT_FLOAT)
  })
  it('supports the rotating cover edge throughout closure, including the handoff',()=>{
    for(let i=0;i<=1000;i++){
      const frame=sampleScenePose({id:'F3',progress:i/1000})
      if(frame.book.close===0||frame.book.close===1)continue
      const active = frame.contacts.filter(c => c.name.startsWith('cover-') && c.active)
      expect(active.length).toBeGreaterThan(0)
      for(const hold of active){
        const a = frame.book.coverEdge, b = frame.book.coverFront
        const dx = b.x-a.x, dy = b.y-a.y
        const t = Math.max(0,Math.min(1,((hold.hand.x-a.x)*dx+(hold.hand.y-a.y)*dy)/(dx*dx+dy*dy)))
        expect(distance(hold.hand,{x:a.x+t*dx,y:a.y+t*dy})).toBeLessThan(.001)
      }
    }
    const closed=sampleScenePose({id:'F3',progress:1})
    expect(closed.book.coverEdge).toEqual({x:111,y:162})
    expect(closed.contacts.some(c=>c.name.startsWith('cover'))).toBe(false)
  })
  it('rests the hand and wand between bubble actions even as the host timer advances', () => {
    const resting = sampleScenePose({id:'F5', progress:0})
    for (const [host, released] of [[.25,0], [.399,0], [.65,1], [.95,2], [1,3]] as const) {
      const frame = sampleScenePose({id:'F5', progress:host, activityProgress:achievedSceneLandmark(host)})
      expect(distance(frame.right.palm, resting.right.palm)).toBeLessThan(.001)
      expect(distance(frame.wand, resting.wand)).toBeLessThan(.001)
      expect(frame.contacts.some(c => c.name === 'wand-handle' && c.active)).toBe(false)
      expect(frame.wand.breath).toBe(0)
      expect(frame.wand.bubbles.filter(b => b.radius > 0)).toHaveLength(released)
      expect(frame.wand.bubbles.filter(b => b.travel === 1)).toHaveLength(released)
    }
  })
  it.each([[0,.4,0], [.4,.75,1], [.75,1,2]] as const)(
    'withdraws, blows, and returns the wand during handling %s to %s',
    (start, end, bubbleIndex) => {
      const frames = Array.from({length:241}, (_, i) => sampleScenePose({
        id:'F5', progress:end, activityProgress:start + (end-start)*i/240,
      }))
      const immersed = frames[0]!.wand
      const blow = frames.find(f => f.wand.breath > .5)
      expect(blow).toBeDefined()
      const {jarX, rimY, rimWidth, rimDepth, ringWidth, ringDepth, length} = BUBBLE_WAND
      const ringAtMouth = blow!.wand.ring
      const lips = {x:blow!.body.x+128, y:blow!.body.y+110}, cheek = {x:blow!.body.x+154, y:blow!.body.y+111}
      expect(distance(ringAtMouth,lips)).toBeLessThan(15)
      expect(distance(ringAtMouth,cheek)).toBeGreaterThan(11)
      expect(immersed.ring.y).toBeGreaterThan(rimY)

      const elbowHeights: number[] = [], wristHeights: number[] = []
      for (const f of frames) {
        const {wand, right} = f
        // The first and fourth cubic endpoints are the outside and inside of the elbow.
        const elbowY = (right.points[7]! + right.points[25]!) / 2
        expect(elbowY - right.points[1]!).toBeGreaterThan(3)
        elbowHeights.push(elbowY)
        wristHeights.push(right.palm.y)
        expect(distance(wand, wand.ring)).toBeCloseTo(length, 3)
        expect(Math.abs(wand.angle-immersed.angle)).toBeLessThan(100)
        // Only the submerged arc of the inclined ellipse has to fit the jar opening.
        let submergedExtent = 0
        for (let j = 0; j < 32; j++) {
          const angle = 2 * Math.PI * j / 32
          const rim = transformScenePoint({
            x:ringWidth*Math.cos(angle), y:length+ringDepth*Math.sin(angle),
          }, wand)
          if (rim.y >= rimY-rimDepth) submergedExtent = Math.max(submergedExtent, Math.abs(rim.x-jarX))
        }
        expect(submergedExtent).toBeLessThan(rimWidth)
        if (distance(wand, immersed) > .1 || wand.breath > 0) {
          expect(distance(right.palm, wand)).toBeLessThan(.05)
          expect(f.contacts.some(c => c.name === 'wand-handle' && c.active)).toBe(true)
        }
        const bubble = wand.bubbles[bubbleIndex]!
        // Allow for both outline strokes as the released bubble arcs past the paw.
        if (bubble.travel > 0) expect(distanceToOutline(bubble,right)).toBeGreaterThan(bubble.radius + 1.5)
      }
      // The forearm does most of the lifting; the tucked upper arm should follow gently.
      const elbowRange = Math.max(...elbowHeights) - Math.min(...elbowHeights)
      const wristRange = Math.max(...wristHeights) - Math.min(...wristHeights)
      expect(wristRange).toBeGreaterThan(10)
      expect(elbowRange).toBeLessThan(wristRange * .75)
      expect(Math.min(...frames.map(f => f.wand.ring.y))).toBeGreaterThan(ringAtMouth.y - 6)
      const release = frames.find(f => f.wand.bubbles[bubbleIndex]!.travel > 0)!.wand
      const bubble = release.bubbles[bubbleIndex]!
      expect(release.breath).toBeGreaterThan(0)
      expect(distance(bubble, release.ring)).toBeLessThan(bubble.radius + 1)
      expect(frames.at(-1)!.wand.bubbles[bubbleIndex]!.y).toBeLessThan(bubble.y-15)
    },
  )
  it('retains a rounded palm and comparable limb area during the boat and tower carries',()=>{
    for(const id of ['F6','F7'] as const){
      const areas={left:[] as number[],right:[] as number[]}
      for(let i=0;i<=1000;i++){
        const frame=sampleScenePose({id,progress:i/1000})
        for(const side of ['left','right'] as const){
          const a=frame[side],p=a.points
          areas[side].push(outlineArea(a))
          expect(Math.hypot(p[12]!-p[18]!,p[13]!-p[19]!)).toBeGreaterThan(8)
        }
      }
      for(const samples of Object.values(areas))expect(Math.max(...samples)/Math.min(...samples)).toBeLessThan(2.1)
    }
  })
  it('stacks one block squarely on the base, stands the other flush beside it and keeps the flag inside the top footprint',()=>{
    const frame=sampleScenePose({id:'F7',progress:1})
    const [base,,step,top]=frame.blocks
    expect(top!.y).toBe(base!.y-BLOCK_HEIGHT)
    expect(top!.x).toBe(base!.x)
    expect(step!.y).toBe(base!.y)
    expect(step!.x).toBe(base!.x+BLOCK_WIDTH)
    expect(frame.flag.y).toBeGreaterThan(top!.y-BLOCK_HEIGHT-6)
    expect(frame.flag.y).toBeLessThan(top!.y-BLOCK_HEIGHT)
    expect(frame.flag.x).toBeGreaterThan(top!.x+6)
    expect(frame.flag.x).toBeLessThan(top!.x+25)
  })
  it('glances down toward the plant, then returns to a centered gaze',()=>{
    const at = (actionProgress:number, staticOnly=false) => sampleScenePose({
      id:'F2', progress:.4, actionKind:'beat', actionProgress, staticOnly,
    }).gaze
    const centered = {x:0,y:0}
    const peak = at(800/1120)
    expect(at(0)).toEqual(centered)
    expect(peak.x).toBeLessThan(0)
    expect(peak.x).toBeGreaterThanOrEqual(-2)
    expect(peak.y).toBeGreaterThan(0)
    expect(peak.y).toBeLessThanOrEqual(2)
    expect(at(.5).x).toBeGreaterThan(peak.x)
    expect(at(.5).x).toBeLessThan(0)
    expect(at(1)).toEqual(centered)
    expect(at(800/1120,true)).toEqual(centered)
  })
  it('relaxes interrupted plant, wand and stretch actions from their current pose',()=>{
    for(const id of ['F2','F5','R1'] as const)for(const status of ['running','paused'] as const)for(const actionProgress of [.2,.5,.75]){
      const previous=sampleScenePose({id,status,progress:.75,activityProgress:.75,actionKind:'beat',actionProgress})
      const ending=sampleScenePose({id,status:'ended',progress:.75,activityProgress:.75,actionKind:'ending',actionProgress:0,endingFromActionProgress:actionProgress})
      expect(ending.left).toEqual(previous.left);expect(ending.right).toEqual(previous.right)
      expect(ending.body).toEqual(previous.body);expect(ending.wand).toEqual(previous.wand)
      expect(ending.gaze).toEqual(previous.gaze)
      const final=sampleScenePose({id,status:'ended',progress:.75,activityProgress:.75,actionKind:'ending',actionProgress:1,endingFromActionProgress:actionProgress})
      const idle=sampleScenePose({id,status:'ended',progress:.75,activityProgress:.75})
      expect(final.left).toEqual(idle.left);expect(final.right).toEqual(idle.right)
      expect(final.body).toEqual(idle.body);expect(final.wand).toEqual(idle.wand)
      expect(final.gaze).toEqual(idle.gaze)
      for(let i=0;i<=100;i++){
        const f=sampleScenePose({id,status:'ended',progress:.75,activityProgress:.75,actionKind:'ending',actionProgress:i/100,endingFromActionProgress:actionProgress})
        expect(outlineArea(f.left)).toBeGreaterThan(100);expect(outlineArea(f.right)).toBeGreaterThan(100)
        for(const c of f.contacts.filter(c=>c.active))expect(distance(c.hand,c.prop)).toBeLessThan(.05)
      }
    }
  })
  it('starts an interrupted rest ending from the exact held sip pose',()=>{
    for(const status of ['running','paused'] as const)for(const sip of [.2,.5,.75]){
      const previous=sampleScenePose({id:'R3',status,progress:0,actionKind:'beat',actionProgress:sip})
      const ending=sampleScenePose({id:'R3',status:'ended',progress:0,actionKind:'ending',actionProgress:0,endingFromActionProgress:sip})
      expect(ending.cup).toEqual(previous.cup)
      expect(ending.left).toEqual(previous.left)
      expect(ending.right).toEqual(previous.right)
      const settled=sampleScenePose({id:'R3',status:'ended',progress:0,actionKind:'ending',actionProgress:1,endingFromActionProgress:sip})
      expect(settled.cup).toEqual(sampleScenePose({id:'R3',status:'ended',progress:0}).cup)
    }
  })
  it('keeps hands, arms and carried props off the eyes and mouth',()=>{
    // The sip (R3) and the blow through the wand (F5) bring the cup and ring to the mouth on purpose.
    const face={eyeLeft:partBox('eyeLeft'),eyeRight:partBox('eyeRight'),mouth:partBox('mouth')}
    for(const id of ids)for(let i=0;i<=100;i++){
      const f=sampleScenePose({id,progress:i/100})
      const shapes=[sampledOutline(f.left),sampledOutline(f.right)]
      if(id==='F7')for(const b of f.blocks)shapes.push([{x:b.x,y:b.y-BLOCK_HEIGHT-6},{x:b.x+31,y:b.y-BLOCK_HEIGHT-6},{x:b.x+31,y:b.y},{x:b.x,y:b.y}])
      if(id==='F4'){const c=f.cup,k=c.scale;shapes.push([{x:c.x-18*k,y:c.y-25*k},{x:c.x+37*k,y:c.y-25*k},{x:c.x+37*k,y:c.y+5*k},{x:c.x-18*k,y:c.y+5*k}])}
      // The face's resting attention, plus the furthest a quiet head tilt carries it either way.
      for(const [name,box] of Object.entries(face))for(const side of [0,-1,1]){
        const eye=name==='mouth'?0:1
        const shift={x:f.attention.x+side*.8+eye*(f.gaze.x+f.attention.x*.6+side*.6),y:f.attention.y+(side?.3:0)+eye*(f.gaze.y+f.attention.y*.6)}
        const placed={l:box.l+f.body.x+shift.x,r:box.r+f.body.x+shift.x,t:box.t+f.body.y+shift.y,b:box.b+f.body.y+shift.y}
        expect(coverage(placed,shapes),`${id} ${i/100} ${name} ${side}`).toBeLessThan(.1)
      }
    }
  })
  it('pours water straight down into the cup, only while the kettle is tilted enough',()=>{
    let poured=0
    for(let i=0;i<=2000;i++){
      const f=sampleScenePose({id:'F4',progress:i/2000})
      if(f.kettle.pour<=0)continue
      poured++
      expect(f.kettle.angle,`tilt at ${i}`).toBeGreaterThan(24)
      const rim={x:f.cup.x+2*f.cup.scale,y:f.cup.y-21*f.cup.scale,half:20*f.cup.scale}
      // The spout is over the opening and close above it, so the water falls rather than flies.
      expect(Math.abs(f.kettle.spout.x-rim.x),`over the cup at ${i}`).toBeLessThan(rim.half)
      expect(rim.y-f.kettle.spout.y,`height at ${i}`).toBeGreaterThan(4)
      expect(rim.y-f.kettle.spout.y,`height at ${i}`).toBeLessThan(16)
      expect(f.kettle.grip).toEqual(f.contacts.find(c=>c.name==='kettle-handle')!.prop)
    }
    expect(poured).toBeGreaterThan(50)
  })
  it('fills the cup only after the water starts and stops as it ends',()=>{
    const firstPour=Array.from({length:2001},(_,i)=>i/2000).find(p=>sampleScenePose({id:'F4',progress:p}).kettle.pour>0)!
    expect(sampleScenePose({id:'F4',progress:firstPour-.02}).cup.liquid).toBe(0)
    expect(sampleScenePose({id:'F4',progress:.2}).cup.liquid).toBe(1)
    expect(sampleScenePose({id:'F4',progress:.2}).kettle.pour).toBe(0)
  })
  it('mirrors the two hands wherever neither is doing a job',()=>{
    for(const [id,progress] of [['F1',0],['F2',.5],['F3',0],['F5',0],['F7',0],['F8',.5]] as const){
      const f=sampleScenePose({id,progress,status:'running'})
      // Mirrored about the body's own middle, wherever it sits at the table.
      const across=2*(f.body.x+120)
      f.left.points.forEach((v,i)=>expect(v,`${id} point ${i}`).toBeCloseTo(i%2===0?across-f.right.points[i]!:f.right.points[i]!,1))
    }
  })
  it('draws the ready and resting arms as exact mirror images',()=>{
    const numbers=(name:string)=>(blueCompanionSpec.parts[name]!.d.match(/-?\d+/g)??[]).map(Number)
    for(const [left,right] of [['armLeft','armRight'],['armLeftPaused','armRightPaused'],['armLeftHappy','armRightHappy']] as const){
      numbers(left).forEach((v,i)=>expect(numbers(right)[i],`${right} ${i}`).toBe(i%2===0?239-v:v))
    }
  })
  it('only lets an arm adjust itself where it is clear of every item and holding nothing',()=>{
    const allowed:Partial<Record<SceneId,'left'|'right'>>={F2:'right',F5:'left',F8:'right'}
    for(const id of ids)for(let i=0;i<100;i++){
      const f=sampleScenePose({id,status:'running',progress:i/100})
      expect(f.flipperArm,`${id} ${i}`).toBe(allowed[id]??null)
      if(!f.flipperArm)continue
      const palm=f[f.flipperArm].palm
      expect(f.contacts.some(c=>c.active&&distance(c.hand,palm)<1),`${id} ${i} holds an item`).toBe(false)
    }
    // The nearest items in each allowed scene stay well beyond the arm's small arc.
    const plant=sampleScenePose({id:'F2',status:'running',progress:.5})
    expect(distance(plant.right.palm,{x:PLANT_POT.x,y:PLANT_POT.rimY})).toBeGreaterThan(90)
    const bubbles=sampleScenePose({id:'F5',status:'running',progress:.5})
    expect(distance(bubbles.left.palm,{x:BUBBLE_WAND.jarX,y:BUBBLE_WAND.rimY})).toBeGreaterThan(55)
    for(const status of ['paused','ended'] as const)if(status==='ended')expect(sampleScenePose({id:'F2',status,progress:.5}).flipperArm).toBeNull()
  })
  it('sets the rest cup down before releasing the supporting hand',()=>{
    const initial=sampleScenePose({id:'R3',status:'running',progress:0})
    const begin=sampleScenePose({id:'R3',status:'ended',progress:0,actionKind:'ending',actionProgress:0})
    expect(begin.cup).toEqual(initial.cup)
    const final=sampleScenePose({id:'R3',status:'ended',progress:0,actionKind:'ending',actionProgress:1})
    expect(final).toEqual(sampleScenePose({id:'R3',status:'ended',progress:0}))
    expect(final.cup).toMatchObject({x:226,y:176,held:0})
    for (const sip of [0,.4,800/1120]) {
      const frames = Math.round(sceneMotionSpec.endingMs.rest * 60 / 1000)
      let previous = sampleScenePose({id:'R3',progress:0,actionKind:'beat',actionProgress:sip})
      let landedInHand = false
      for (let i = 0; i <= frames; i++) {
        const f = sampleScenePose({id:'R3',status:'ended',progress:0,actionKind:'ending',actionProgress:i/frames,endingFromActionProgress:sip})
        const holding = f.contacts.some(c=>c.name==='cup-handle' && c.active)
        if (distance(f.cup,final.cup) > .001) expect(holding).toBe(true)
        else if (holding) landedInHand = true
        if (holding) {
          const handle = transformScenePoint({x:SCENE_CUP_HANDLE.x*f.cup.scale, y:SCENE_CUP_HANDLE.y*f.cup.scale}, f.cup)
          expect(distance(f.right.palm,handle)).toBeLessThan(.001)
        }
        // The saucer starts at x=211. Arrive from above and keep the base on it after release.
        if (f.cup.x >= 211) expect(f.cup.y).toBeLessThanOrEqual(final.cup.y)
        if (!holding) expect(f.cup).toMatchObject({x:226,y:176,angle:0})
        for (const side of ['left','right'] as const) {
          expect(distance(f[side].palm,previous[side].palm)).toBeLessThan(3.2)
        }
        previous = f
      }
      expect(landedInHand).toBe(true)
    }
  })
})
