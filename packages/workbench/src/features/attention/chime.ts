import { defaults, workbenchPreferences, type WorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'

export type Chime = 'done' | 'need'

/** A sine with a rounded attack, a pitch glide and a natural decay. */
function voice(context: BaseAudioContext, out: AudioNode, at: number, from: number, to: number, level: number,
  length: number, attack = 0.005, glide = 0.07) {
  const tone = context.createOscillator()
  const gain = context.createGain()
  tone.frequency.setValueAtTime(from, at)
  tone.frequency.exponentialRampToValueAtTime(to, at + glide)
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(level, at + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  tone.connect(gain).connect(out)
  tone.start(at)
  tone.stop(at + length)
}

/** Cete's own sound, built from tones instead of a recording. Returns when it has faded, in seconds. */
export function schedule(context: BaseAudioContext, kind: Chime, volume: number, at = context.currentTime,
  sound: WorkbenchPreferences['completionSound'] = defaults.completionSound) {
  const out = context.createGain()
  // Loudness is heard on a curve, so half of the slider should sound like half.
  out.gain.value = (volume / 100) ** 2 * 0.55
  out.connect(context.destination)
  // A soft echo, darker than the sound itself, puts it under water.
  const echo = context.createDelay(0.5)
  const feedback = context.createGain()
  const dark = context.createBiquadFilter()
  echo.delayTime.value = 0.14
  feedback.gain.value = kind === 'need' || sound === 'bubbles' ? 0.28 : 0.16
  dark.frequency.value = 1400
  out.connect(echo).connect(dark).connect(feedback).connect(echo)
  feedback.connect(context.destination)
  const note = (offset: number, hz: number, level: number, length: number, attack = 0.008) =>
    voice(context, out, at + offset, hz, hz, level, length, attack)
  if (kind === 'need') {
    // The same bubble twice, left open like a question.
    voice(context, out, at, 494, 740, 0.85, 0.22)
    voice(context, out, at + 0.18, 494, 740, 0.85, 0.4)
  } else if (sound === 'pearl') {
    // A single drop with a much smaller reflection.
    voice(context, out, at, 435, 784, 0.83, 0.34, 0.006, 0.035)
    voice(context, out, at + 0.09, 990, 1175, 0.29, 0.42, 0.009, 0.028)
    note(0.095, 587, 0.24, 0.52)
  } else if (sound === 'glass') {
    // A pair of glassy strikes with short, slightly inharmonic overtones.
    for (const [offset, hz, level] of [[0, 659, 0.42], [0.135, 988, 0.32]] as const) {
      note(offset, hz, level, 0.96)
      note(offset, hz * 2.01, level * 0.24, 0.38, 0.004)
      note(offset, hz * 3.87, level * 0.09, 0.17, 0.003)
    }
  } else if (sound === 'whale') {
    voice(context, out, at, 233, 294, 0.42, 0.99, 0.07, 0.24)
    voice(context, out, at, 466, 588, 0.18, 0.71, 0.055, 0.24)
    voice(context, out, at + 0.165, 415, 440, 0.32, 1.04, 0.085, 0.15)
  } else if (sound === 'breeze') {
    // Muted wooden bars. The third strike rings out.
    for (const [offset, hz, length] of [[0, 523, 0.31], [0.088, 659, 0.32], [0.19, 880, 0.59]] as const) {
      note(offset, hz, 0.52, length, 0.004)
      note(offset, hz * 3.98, 0.105, 0.092, 0.002)
    }
  } else {
    // Two bubbles rise over a low note, like a whale coming up for air.
    voice(context, out, at, 175, 196, 0.5, 0.7)
    voice(context, out, at, 392, 587, 0.7, 0.26)
    voice(context, out, at + 0.12, 587, 880, 0.5, 0.5)
  }
  return at + 1.4
}

export function playChime(kind: Chime) {
  const { sound, soundVolume, completionSound } = workbenchPreferences()
  if (!sound || !soundVolume) return
  try {
    const context = new AudioContext()
    const end = schedule(context, kind, soundVolume, context.currentTime, completionSound)
    window.setTimeout(() => void context.close(), (end - context.currentTime) * 1000)
  } catch { /* No audio device. The interface already shows the result. */ }
}
