import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The optional click sound: one short sound per mouse press, its first peak on the frame that shows the press.
 *
 * The clicks are mixed into one mono track here, sample by sample, and ffmpeg only encodes it. The built-in sound
 * is computed, not a recording, so the package ships no audio file and nobody else's licence.
 */

export interface ClickSoundOptions {
  /** A sound of your own, any format ffmpeg reads; a relative path starts at the working folder. Default: the built-in click. */
  file?: string
  /** The click's peak level, above 0 up to 1 (full scale). Default 0.5. */
  volume?: number
}

/** `true`: the built-in click. A string: a sound file. Options for the volume. `false`: no sound, no audio track. */
export type ClickSound = boolean | string | ClickSoundOptions

export const SOUND_RATE = 48_000

/** Fills in the defaults; undefined when the sound is off. Throws on a volume out of range. */
export function resolveClickSound(sound?: ClickSound): { file?: string; volume: number } | undefined {
  if (!sound) return undefined
  const { file, volume = 0.5 } =
    sound === true ? ({} as ClickSoundOptions) : typeof sound === 'string' ? { file: sound } : sound
  if (!(volume > 0 && volume <= 1)) throw new Error(`clickSound.volume is ${volume}; it goes above 0 up to 1`)
  return { file, volume }
}

/** The built-in click: a mouse switch as a few damped tones and a breath of noise, 60 ms, the same every time. */
export function builtInClick(rate = SOUND_RATE): Float32Array {
  // Hz, level, decay in seconds: the switch's snap on top, the shell's knock below.
  const tones = [
    [340, 0.35, 0.007],
    [1750, 0.55, 0.0035],
    [3100, 0.6, 0.0022],
    [5200, 0.3, 0.0012],
  ]
  let seed = 1
  return Float32Array.from({ length: Math.round(rate * 0.06) }, (_, i) => {
    const t = i / rate
    seed = (seed * 16_807) % 2_147_483_647
    const noise = (seed / 2_147_483_647) * 2 - 1
    let value = 0.35 * noise * Math.exp(-t / 0.0011)
    for (const [hz, level, decay] of tones) value += level * Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / decay)
    return value * Math.min(1, t / 0.0002)
  })
}

/**
 * Gets a sound ready to land on a frame: cuts the silence it opens with (recordings often have about 0.1 s), sets its
 * loudest sample to `volume`, and finds its first peak (`peak`, a sample index), the part that has to meet the
 * picture. The first peak is the top of the first 3 ms that reach 30 % of the loudest sample, so in a recording of
 * a whole click the press counts, not a louder release.
 */
export function alignSound(samples: Float32Array, volume: number, rate = SOUND_RATE) {
  const loudest = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  if (loudest < 0.001) throw new Error('the click sound is silent')
  const reaches = (part: number) => samples.findIndex(value => Math.abs(value) >= loudest * part)
  const rise = reaches(0.3)
  let peak = rise
  for (let i = rise; i < Math.min(samples.length, rise + rate * 0.003); i += 1)
    if (Math.abs(samples[i]) > Math.abs(samples[peak])) peak = i
  // Noise in the lead-in can pass 2 % long before the click, so keep 10 ms before the peak at most.
  const start = Math.max(reaches(0.02), peak - Math.round(rate * 0.01), 0)
  return {
    samples: samples.slice(start).map(value => (value / loudest) * volume),
    peak: peak - start,
  }
}

/** One track of `seconds`, with the sound's first peak at each of `times` (video seconds). */
export function mixClicks(
  times: number[],
  sound: { samples: Float32Array; peak: number },
  seconds: number,
  rate = SOUND_RATE
): Float32Array {
  const track = new Float32Array(Math.round(seconds * rate))
  for (const time of times) {
    const at = Math.round(time * rate) - sound.peak
    for (let i = Math.max(0, -at); i < sound.samples.length && at + i < track.length; i += 1)
      track[at + i] += sound.samples[i]
  }
  return track
}

/**
 * The clicks of a comparison whose sides play together: one input drives both, so a press of the after side within
 * 0.1 s of one on the before side is the same click, heard once.
 */
export function mergeClicks(before: number[], after: number[]): number[] {
  const own = after.filter(time => !before.some(other => Math.abs(other - time) <= 0.1))
  return [...before, ...own].sort((a, b) => a - b)
}

/** A mono 16-bit WAV file. */
export function toWav(track: Float32Array, rate = SOUND_RATE): Buffer {
  const wav = Buffer.alloc(44 + track.length * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + track.length * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(1, 22) // mono
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(track.length * 2, 40)
  track.forEach((value, i) => wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32_767), 44 + i * 2))
  return wav
}

/** The sound to mix, or undefined when it is off. Reads a custom file with ffmpeg; throws when it can't. */
export function loadClickSound(sound?: ClickSound) {
  const options = resolveClickSound(sound)
  if (!options) return undefined
  if (!options.file) return alignSound(builtInClick(), options.volume)
  const file = resolve(options.file)
  if (!existsSync(file)) throw new Error(`clickSound: no file ${file}`)
  // Ten seconds are plenty for a click, and keep a song picked by mistake out of memory.
  const args = ['-v', 'error', '-t', '10', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(SOUND_RATE)]
  let bytes: Buffer
  try {
    bytes = execFileSync('ffmpeg', [...args, '-f', 'f32le', '-'], {
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    throw new Error(`clickSound: ffmpeg can't read ${file}: ${String((error as { stderr?: Buffer }).stderr).trim()}`)
  }
  const samples = Float32Array.from({ length: Math.floor(bytes.length / 4) }, (_, i) => bytes.readFloatLE(i * 4))
  return alignSound(samples, options.volume)
}

/**
 * Writes the click track to `wav` and returns the ffmpeg arguments that add it, as input number `input`. Both are
 * empty when the sound is off. A video without clicks still gets a (silent) track, so `--reel` can join it.
 */
export function clickTrack(sound: ClickSound | undefined, times: number[], seconds: number, wav: string, input: number) {
  const loaded = loadClickSound(sound)
  if (!loaded) return { inputs: [], output: [] }
  writeFileSync(wav, toWav(mixClicks(times, loaded, seconds)))
  return { inputs: ['-i', wav], output: ['-map', `${input}:a`, '-c:a', 'aac', '-b:a', '160k'] }
}
