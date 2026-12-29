import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SOUND_EFFECTS } from './sound-effects.ts'

/**
 * A video's sound: the optional click on each mouse press, and the sounds a page or a scene asks for by name when
 * something happens (`evertake.sound('thunk')`, `d.sound('thunk')`). Each one's first peak lands on the frame that
 * shows what it goes with.
 *
 * All of it is mixed into one mono track here, sample by sample, and ffmpeg only encodes it. The built-in sounds
 * (the click, and `sound-effects.ts`) are computed, not recordings, so the package ships no audio file and nobody
 * else's licence.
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

/** A named sound: a file, or a file with its peak level. Without a `file`, the built-in sound of that name, at its own level. */
export type Sound = string | ClickSoundOptions

/** The project's sounds by name, beside the built-in ones; one with a built-in's name replaces it. */
export type Sounds = Record<string, Sound>

/** How one sound plays. */
export interface SoundOptions {
  /** Its peak level, above 0 up to 1 (full scale). Default: the level the sound has in the config, or its own (0.5 for a file). */
  volume?: number
  /** Seconds to wait before it. Default 0. */
  delay?: number
  /** Plays it faster and higher (2 is an octave up) or slower and lower, from 0.25 to 4. Default 1. */
  pitch?: number
}

/** What a filmed page finds at `window.evertake`. Nowhere else, so an app calls `window.evertake?.sound('thunk')`. */
export interface PageApi {
  sound: (name: string, options?: SoundOptions) => void
}

/** One sound in a video: its name, when it is heard (seconds), and how. */
export interface SoundCue {
  time: number
  name: string
  volume?: number
  pitch?: number
}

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

/** The names that can be played. */
export const soundNames = (sounds: Sounds = {}) => [...new Set([...Object.keys(SOUND_EFFECTS), ...Object.keys(sounds)])]

/** Throws on a name that is no sound, and on an option out of range. */
export function checkSound(name: string, { volume = 1, delay = 0, pitch = 1 }: SoundOptions = {}, sounds: Sounds = {}) {
  if (!soundNames(sounds).includes(name))
    throw new Error(`no sound "${name}": there is ${soundNames(sounds).join(', ')}. Add your own to \`sounds\` in the config`)
  if (!(volume > 0 && volume <= 1)) throw new Error(`sound "${name}": volume is ${volume}; it goes above 0 up to 1`)
  if (!(delay >= 0 && delay < Infinity)) throw new Error(`sound "${name}": delay is ${delay}; it is in seconds, from 0`)
  if (!(pitch >= 0.25 && pitch <= 4)) throw new Error(`sound "${name}": pitch is ${pitch}; it goes from 0.25 to 4`)
}

/** `samples` played `pitch` times as fast. */
export const repitch = (samples: Float32Array, pitch: number) =>
  pitch === 1
    ? samples
    : Float32Array.from({ length: Math.floor((samples.length - 1) / pitch) + 1 }, (_, i) => {
        const at = Math.floor(i * pitch)
        const next = samples[at + 1] ?? 0
        return samples[at] + (next - samples[at]) * (i * pitch - at)
      })

/**
 * Gets a sound ready to land on a frame: cuts the silence it opens with (recordings often have about 0.1 s), sets its
 * loudest sample to `volume`, and finds its first peak (`peak`, a sample index), the part that has to meet the
 * picture. The first peak is the top of the first 3 ms that reach 30 % of the loudest sample, so in a recording of
 * a whole click the press counts, not a louder release. At most `lead` seconds are kept before that peak: a click has
 * no more, and what comes earlier in a recording of one is the room. A sound that swells needs all of it.
 */
export function alignSound(samples: Float32Array, volume: number, rate = SOUND_RATE, lead = 0.01) {
  const loudest = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  if (loudest < 0.001) throw new Error('the sound is silent')
  const reaches = (part: number) => samples.findIndex(value => Math.abs(value) >= loudest * part)
  const rise = reaches(0.3)
  let peak = rise
  for (let i = rise; i < Math.min(samples.length, rise + rate * 0.003); i += 1)
    if (Math.abs(samples[i]) > Math.abs(samples[peak])) peak = i
  // Noise in the lead-in can pass 2 % long before the click.
  const start = Math.max(reaches(0.02), peak - Math.round(rate * lead), 0)
  return {
    samples: samples.slice(start).map(value => (value / loudest) * volume),
    peak: peak - start,
  }
}

type ReadySound = ReturnType<typeof alignSound>

/** One track of `seconds`, with each sound's first peak at its `time` (video seconds). */
export function mixSounds(parts: { time: number; sound: ReadySound }[], seconds: number, rate = SOUND_RATE): Float32Array {
  const track = new Float32Array(Math.round(seconds * rate))
  for (const { time, sound } of parts) {
    const at = Math.round(time * rate) - sound.peak
    for (let i = Math.max(0, -at); i < sound.samples.length && at + i < track.length; i += 1)
      track[at + i] += sound.samples[i]
  }
  return track
}

/**
 * Turns a track down where sounds on top of each other pass `ceiling`, and only there. Each 5 ms has the gain its
 * loudest sample needs; the gain moves in straight lines between the lower ones of neighbours, so nothing passes, and
 * it comes back over about 0.1 s.
 */
export function limit(track: Float32Array, ceiling = 0.89, rate = SOUND_RATE): Float32Array {
  const size = Math.round(rate * 0.005)
  const needs = Array.from({ length: Math.ceil(track.length / size) }, (_, block) => {
    const loudest = track.subarray(block * size, (block + 1) * size).reduce((max, value) => Math.max(max, Math.abs(value)), 0)
    return Math.min(1, ceiling / loudest)
  })
  const edges = [...needs, 1].map((need, i) => Math.min(need, needs[i - 1] ?? 1))
  for (let i = 1; i < edges.length; i += 1) edges[i] = Math.min(edges[i], edges[i - 1] + 0.05)
  return track.map((value, i) => {
    const block = Math.floor(i / size)
    return value * (edges[block] + (edges[block + 1] - edges[block]) * ((i % size) / size))
  })
}

/**
 * The clicks of a comparison whose sides play together: one input drives both, so a press of the after side within
 * 0.1 s of one on the before side is the same click, heard once.
 */
export function mergeClicks(before: number[], after: number[]): number[] {
  const own = after.filter(time => !before.some(other => Math.abs(other - time) <= 0.1))
  return [...before, ...own].sort((a, b) => a - b)
}

/** The same for sounds: one that both sides ask for within 0.1 s is heard once. */
export function mergeCues(before: SoundCue[], after: SoundCue[]): SoundCue[] {
  const same = (a: SoundCue, b: SoundCue) => a.name === b.name && Math.abs(a.time - b.time) <= 0.1
  return [...before, ...after.filter(cue => !before.some(other => same(other, cue)))].sort((a, b) => a.time - b.time)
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

/** A sound file's samples, read with ffmpeg. `what` names it in the error when it can't be. */
function readSound(path: string, what: string): Float32Array {
  const file = resolve(path)
  if (!existsSync(file)) throw new Error(`${what}: no file ${file}`)
  // Ten seconds are plenty for a sound, and keep a song picked by mistake out of memory.
  const args = ['-v', 'error', '-t', '10', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(SOUND_RATE)]
  let bytes: Buffer
  try {
    bytes = execFileSync('ffmpeg', [...args, '-f', 'f32le', '-'], {
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    throw new Error(`${what}: ffmpeg can't read ${file}: ${String((error as { stderr?: Buffer }).stderr).trim()}`)
  }
  return Float32Array.from({ length: Math.floor(bytes.length / 4) }, (_, i) => bytes.readFloatLE(i * 4))
}

/** The click to mix, or undefined when it is off. Throws when its file can't be read. */
export function loadClickSound(sound?: ClickSound) {
  const options = resolveClickSound(sound)
  if (!options) return undefined
  return alignSound(options.file ? readSound(options.file, 'clickSound') : builtInClick(), options.volume)
}

/** A named sound's samples and its peak level. Throws when there is none, or its file can't be read. */
export function loadSound(name: string, sounds: Sounds = {}) {
  const own = Object.hasOwn(sounds, name) ? sounds[name] : {}
  const { file, volume = file || !Object.hasOwn(SOUND_EFFECTS, name) ? 0.5 : SOUND_EFFECTS[name].level } =
    typeof own === 'string' ? { file: own } : own
  checkSound(name, { volume }, sounds)
  if (file) return { samples: readSound(file, `sounds.${name}`), volume }
  if (!Object.hasOwn(SOUND_EFFECTS, name)) throw new Error(`sounds.${name} has no file, and there is no built-in "${name}"`)
  return { samples: SOUND_EFFECTS[name].make(SOUND_RATE), volume }
}

/** What there is to hear in a video: the presses (video seconds) and the click for them, the cues and the config's sounds. */
export interface Heard {
  clickSound?: ClickSound
  clicks: number[]
  sounds?: Sounds
  cues: SoundCue[]
}

/**
 * Writes the sound track to `wav` and returns the ffmpeg arguments that add it, as input number `input`. Both are
 * empty when the click is off and nothing asked for a sound. With the click on, a video without clicks still gets a
 * (silent) track.
 */
export function soundTrack({ clickSound, clicks, sounds, cues }: Heard, seconds: number, wav: string, input: number) {
  const click = loadClickSound(clickSound)
  if (!click && !cues.length) return { inputs: [], output: [] }
  const loaded = new Map([...new Set(cues.map(cue => cue.name))].map(name => [name, loadSound(name, sounds)]))
  const parts = click ? clicks.map(time => ({ time, sound: click })) : []
  for (const { time, name, volume, pitch = 1 } of cues) {
    const { samples, volume: own } = loaded.get(name)!
    parts.push({ time, sound: alignSound(repitch(samples, pitch), volume ?? own, SOUND_RATE, Infinity) })
  }
  const track = mixSounds(parts, seconds)
  writeFileSync(wav, toWav(cues.length ? limit(track) : track))
  return { inputs: ['-i', wav], output: ['-map', `${input}:a`, '-c:a', 'aac', '-b:a', '160k'] }
}

/** `window.evertake` in every filmed page: hands the sounds it asks for to the director, once that is filming. */
export const soundScript = `
(() => {
  window.evertake ??= {
    sound(name, options) {
      window.__demoSound?.({ name: String(name), options, at: performance.now(), page: performance.timeOrigin })
    },
  }
})()
`
