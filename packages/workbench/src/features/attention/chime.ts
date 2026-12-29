import { workbenchPreferences } from '../../preferences/workbenchPreferences.ts'

export type Chime = 'done' | 'need'

/** A bubble rising through water: a short tone that bends upward as it fades. */
function bubble(context: BaseAudioContext, out: AudioNode, at: number, from: number, to: number, level: number, length: number) {
  const tone = context.createOscillator()
  const gain = context.createGain()
  tone.frequency.setValueAtTime(from, at)
  tone.frequency.exponentialRampToValueAtTime(to, at + 0.07)
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(level, at + 0.005)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  tone.connect(gain).connect(out)
  tone.start(at)
  tone.stop(at + length)
}

/** Cete's own sound, built from tones instead of a recording. Returns when it has faded, in seconds. */
export function schedule(context: BaseAudioContext, kind: Chime, volume: number, at = context.currentTime) {
  const out = context.createGain()
  // Loudness is heard on a curve, so half of the slider should sound like half.
  out.gain.value = (volume / 100) ** 2 * 0.55
  out.connect(context.destination)
  // A soft echo, darker than the sound itself, puts it under water.
  const echo = context.createDelay(0.5)
  const feedback = context.createGain()
  const dark = context.createBiquadFilter()
  echo.delayTime.value = 0.14
  feedback.gain.value = 0.28
  dark.frequency.value = 1400
  out.connect(echo).connect(dark).connect(feedback).connect(echo)
  feedback.connect(context.destination)
  if (kind === 'done') {
    // Two bubbles rise over a low note, like a whale coming up for air.
    bubble(context, out, at, 175, 196, 0.5, 0.7)
    bubble(context, out, at, 392, 587, 0.7, 0.26)
    bubble(context, out, at + 0.12, 587, 880, 0.5, 0.5)
  } else {
    // The same bubble twice, left open like a question.
    bubble(context, out, at, 494, 740, 0.85, 0.22)
    bubble(context, out, at + 0.18, 494, 740, 0.85, 0.4)
  }
  return at + 1.4
}

export function playChime(kind: Chime) {
  const { sound, soundVolume } = workbenchPreferences()
  if (!sound || !soundVolume) return
  try {
    const context = new AudioContext()
    const end = schedule(context, kind, soundVolume)
    window.setTimeout(() => void context.close(), (end - context.currentTime) * 1000)
  } catch { /* No audio device. The interface already shows the result. */ }
}
