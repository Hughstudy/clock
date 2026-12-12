import { rhythm } from '../data/tide'
import { TIDE_MS } from '../logic/tide'

// Original procedural surf. The three noise fields are synthesized locally.
// No sound file, microphone, sample library, music or network source.
const RATE = 24_000
const CURVE_HZ = 40
const clamp = (n: number) => Math.max(0, Math.min(1, n))
const ease = (n: number) => (1 - Math.cos(Math.PI * clamp(n))) / 2

/** Independent streams make the swell broad and the spray wider still. */
function noise(context: BaseAudioContext, frames: number, seed: number, width: number) {
  const buffer = context.createBuffer(2, frames, RATE)
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1)
  const center = Math.sqrt(1 - width * width)
  const sample = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return seed / 2147483648
  }
  for (let i = 0; i < frames; i++) {
    const shared = sample() * center
    left[i] = shared + sample() * width
    right[i] = shared + sample() * width
  }
  return buffer
}

/** Sample slow controls, leaving filtering and interpolation to the audio thread.
 * Absolute positions keep small wavelets in place through a pause or seek. */
export function surfCurves(elapsedMs: number, duration: number) {
  const count = Math.max(2, Math.ceil(duration * CURVE_HZ) + 1)
  const swell = new Float32Array(count), wash = new Float32Array(count), foam = new Float32Array(count)
  const cutoff = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const ms = elapsedMs + 1000 * duration * i / (count - 1)
    const t = ms / 1000
    const offset = ms % rhythm.cycleMs
    const rise = offset < rhythm.inhaleMs
    const phase = rise ? offset / rhythm.inhaleMs : (offset - rhythm.inhaleMs) / (rhythm.cycleMs - rhythm.inhaleMs)
    const level = rise ? ease(phase) : 1 - ease(phase)
    // A rolling low wave leads the crest. The finer wash trails it on the way back.
    const breaker = rise ? ease((phase - .48) / .52) : 1 - ease(phase / .68)
    const retreat = rise ? 0 : ease(phase / .32) * (1 - ease((phase - .32) / .68))
    const roll = .94 + .09 * Math.sin(1.77 * t) + .055 * Math.sin(4.71 * t + .6)
    const ripple = 1 + .12 * Math.sin(3.21 * t) + .08 * Math.sin(7.47 * t) + .045 * Math.sin(17.9 * t + 2)
    swell[i] = (.055 + .27 * level + .055 * breaker) * roll
    wash[i] = (.009 + .083 * level + .046 * breaker + .022 * retreat) * ripple
    foam[i] = (.001 + .046 * breaker + .023 * retreat) * ripple * (.88 + .12 * Math.sin(11.2 * t))
    cutoff[i] = 590 + 620 * level + 520 * breaker + 400 * retreat
  }
  return { swell, wash, foam, cutoff }
}

/** A finite graph, seekable to any point of the main timer. It has no completion callback. */
export function scheduleSurf(context: BaseAudioContext, elapsedMs: number) {
  const duration = (TIDE_MS - elapsedMs) / 1000
  if (duration <= .05) return null
  const curves = surfCurves(elapsedMs, duration)
  const master = context.createGain()
  const layer = (frames: number, seed: number, width: number, low: number, high: number) => {
    const source = context.createBufferSource()
    source.buffer = noise(context, frames, seed, width)
    source.loop = true
    const floor = context.createBiquadFilter(), ceiling = context.createBiquadFilter()
    floor.type = 'highpass'
    floor.frequency.value = low
    ceiling.type = 'lowpass'
    ceiling.frequency.value = high
    floor.Q.value = ceiling.Q.value = -3
    const level = context.createGain()
    source.connect(floor).connect(ceiling).connect(level).connect(master)
    return { source, level: level.gain, cutoff: ceiling.frequency }
  }
  const sea = layer(83117, 0x29b47, .38, 75, 390)
  const shore = layer(71549, 0x869bc, .72, 260, 1100)
  const spray = layer(53051, 0x531ad, .92, 1450, 5100)
  const start = context.currentTime
  const end = start + duration
  const tracks = [sea, shore, spray]
  sea.level.setValueCurveAtTime(curves.swell, start, duration)
  shore.level.setValueCurveAtTime(curves.wash, start, duration)
  shore.cutoff.setValueCurveAtTime(curves.cutoff, start, duration)
  spray.level.setValueCurveAtTime(curves.foam, start, duration)
  master.gain.setValueAtTime(0, start)
  master.gain.linearRampToValueAtTime(1, start + Math.min(.24, duration / 3))
  master.gain.setValueAtTime(1, end - Math.min(.65, duration / 3))
  master.gain.linearRampToValueAtTime(0, end)
  // Separate output fader so stopping mid-ramp cannot introduce a click.
  const output = context.createGain()
  master.connect(output).connect(context.destination)
  for (const { source } of tracks) {
    source.start(start, (elapsedMs / 1000) % source.buffer!.duration)
    source.stop(end)
  }
  return {
    position: () => elapsedMs + (context.currentTime - start) * 1000,
    stop(immediate = false) {
      const now = context.currentTime
      if (immediate) output.disconnect()
      else {
        output.gain.setValueAtTime(1, now)
        output.gain.linearRampToValueAtTime(0, now + .08)
      }
      for (const { source } of tracks) source.stop(Math.min(end, immediate ? now : now + .09))
    },
  }
}
