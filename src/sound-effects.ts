/**
 * The built-in sound effects, computed from damped tones and filtered noise: the same samples every time. Their loudest
 * sample is set when they are mixed, so levels inside a sound only weigh its parts against each other.
 */

export interface SoundEffect {
  /**
   * Its peak level unless a video asks for another. Two sounds with the same peak can be 20 dB apart to the ear (a long
   * tone against a short tick), so each has its own. All of them are 2 to 9 dB louder than the click at 0.5, steps least and
   * ends most: 8 dB less and a phone's speaker loses them.
   */
  level: number
  make: (rate: number) => Float32Array
}

type Tone = [hz: number, level: number, decay: number]

const samples = (rate: number, seconds: number, at: (t: number) => number) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => at(i / rate))

/** Tones struck together, each dying away at its own `decay` (per second). */
const tones = (rate: number, seconds: number, ...parts: Tone[]) =>
  samples(rate, seconds, t =>
    parts.reduce((sum, [hz, level, decay]) => sum + level * Math.sin(2 * Math.PI * hz * t) * Math.exp(-t * decay), 0)
  )

/** White noise. */
function white(rate: number, seconds: number) {
  let seed = 1
  return samples(rate, seconds, () => (seed = (seed * 16_807) % 2_147_483_647) / 1_073_741_823.5 - 1)
}

/** Keeps what is between `low` and `high` Hz of `out`, in place: a high-pass and a low-pass (RBJ biquads). */
function band(rate: number, out: Float32Array, low: number, high: number) {
  for (const [hz, side] of [[low, -1], [high, 1]]) {
    const cos = Math.cos((2 * Math.PI * hz) / rate)
    const alpha = Math.sin((2 * Math.PI * hz) / rate) * Math.SQRT1_2
    const gain = (1 - side * cos) / 2 / (1 + alpha)
    let [x1, x2, y1, y2] = [0, 0, 0, 0]
    out.forEach((x, i) => {
      const y = gain * (x + side * 2 * x1 + x2) + (2 * cos * y1 - (1 - alpha) * y2) / (1 + alpha)
      ;[x2, x1, y2, y1] = [x1, x, y1, y]
      out[i] = y
    })
  }
  return out
}

/** Noise between `low` and `high` Hz. */
const noise = (rate: number, seconds: number, low: number, high: number) => band(rate, white(rate, seconds), low, high)

/** Adds `part` to `into`, `seconds` in, each sample times `level(t)`. */
function add(rate: number, into: Float32Array, part: Float32Array, seconds: number, level: (t: number) => number) {
  const start = Math.round(seconds * rate)
  for (let i = 0; i < part.length && start + i < into.length; i += 1) into[start + i] += part[i] * level(i / rate)
  return into
}

/** `dry` in a small room: 300 echoes at scattered times over 0.22 s, `wet` as loud together as the sound itself. */
function room(rate: number, dry: Float32Array, wet: number) {
  const echoes = new Float32Array(dry.length + Math.round(rate * 0.22))
  const scatter = white(300, 2)
  let power = 0
  for (let i = 0; i < 300; i += 1) {
    const t = ((i + (scatter[i] + 1) / 2) / 300) * 0.22
    const level = Math.sign(scatter[300 + i]) * Math.exp(-t * 26)
    power += level ** 2
    add(rate, echoes, dry, t, () => level)
  }
  band(rate, echoes, 250, 3500)
  const out = echoes.map((value, i) => (dry[i] ?? 0) + (value * wet) / Math.sqrt(power))
  return out.map((value, i) => value * Math.min(1, (out.length - 1 - i) / rate / 0.03))
}

/** One key of a piano with felt between hammer and string: round, no edge to its start. */
const felt = (rate: number, hz: number) =>
  add(
    rate,
    tones(rate, 0.55, [hz, 1, 9], [hz * 2.002, 0.32, 14], [hz * 3.006, 0.12, 20], [hz * 4.01, 0.04, 28]),
    noise(rate, 0.55, 120, 600),
    0,
    t => 0.5 * Math.exp(-t * 110)
  ).map((value, i) => value * Math.sin((Math.PI / 2) * Math.min(1, i / rate / 0.007)) ** 2)

/** One bar of a marimba: short, with the bar's own overtones. */
const wood = (rate: number, hz: number) =>
  tones(rate, 0.4, [hz, 1, 17], [hz * 3.93, 0.16, 42], [hz * 9.2, 0.04, 90]).map(
    (value, i) => value * Math.sin((Math.PI / 2) * Math.min(1, i / rate / 0.0015)) ** 2
  )

/** Notes one after another in a small room: `[Hz, level, seconds in]`. */
function phrase(rate: number, note: typeof felt, wet: number, ...notes: [hz: number, level: number, at: number][]) {
  const out = new Float32Array(Math.round(rate * (0.55 + notes.at(-1)![2])))
  for (const [hz, level, at] of notes) add(rate, out, note(rate, hz), at, () => level)
  return room(rate, out, wet)
}

export const SOUND_EFFECTS: Record<string, SoundEffect> = {
  /** A small change: one felted piano key. */
  felt: { level: 0.19, make: rate => phrase(rate, felt, 0.18, [392, 1, 0]) },
  /** The big change of a video, in felt: two keys. */
  'felt-big': { level: 0.2, make: rate => phrase(rate, felt, 0.2, [261.6, 1, 0], [392, 0.7, 0.09]) },
  /** One step of a slider or a list, in felt. */
  'felt-step': { level: 0.15, make: rate => phrase(rate, felt, 0.12, [523.2, 1, 0]).map((value, i) => value * Math.max(0, 1 - i / rate / 0.25)) },
  /** The end of a video, in felt: three keys going up. */
  'felt-end': { level: 0.25, make: rate => phrase(rate, felt, 0.22, [261.6, 1, 0], [329.6, 0.8, 0.08], [392, 0.8, 0.16]) },
  /** A small change: one marimba bar, brighter and shorter than felt. */
  wood: { level: 0.235, make: rate => phrase(rate, wood, 0.12, [523.2, 1, 0]) },
  /** The big change of a video, in wood: three bars going up. */
  'wood-big': { level: 0.21, make: rate => phrase(rate, wood, 0.14, [523.2, 1, 0], [659.2, 0.8, 0.07], [784, 0.7, 0.14]) },
  /** One step of a slider or a list, in wood. */
  'wood-step': { level: 0.165, make: rate => phrase(rate, wood, 0.08, [784, 1, 0]) },
  /** The end of a video, in wood: two bars going up. */
  'wood-end': { level: 0.275, make: rate => phrase(rate, wood, 0.16, [784, 1, 0], [1046.4, 0.9, 0.1]) },
  /** Something flies past: noise that swells and falls, its high part first. */
  whoosh: {
    level: 0.2,
    make(rate) {
      const out = new Float32Array(Math.round(rate * 0.8))
      const bands = [[180, 500, 0.9], [400, 1100, 0.7], [800, 2200, 0.45]]
      bands.forEach(([low, high, level], i) =>
        add(rate, out, noise(rate, 0.8, low, high), 0, t => level * Math.exp(-(((t - 0.24 + 0.07 * i) / (0.19 - 0.05 * i)) ** 2)))
      )
      // From and to silence.
      return out.map((value, i) => value * Math.min(1, i / rate / 0.03, (out.length - i) / rate / 0.1))
    },
  },
  /** Something solid lands or snaps into place. */
  thunk: {
    level: 0.3,
    make: rate =>
      add(rate, tones(rate, 0.35, [74, 0.9, 17], [149, 0.4, 26], [410, 0.16, 50]), noise(rate, 0.35, 700, 4200), 0, t => 0.5 * Math.exp(-t * 70)),
  },
  /** A knock on metal. */
  metal: {
    level: 0.3,
    make: rate =>
      add(
        rate,
        tones(rate, 0.5, [930, 0.22, 22], [1710, 0.16, 27], [2890, 0.12, 34], [4470, 0.07, 44], [120, 0.5, 30]),
        noise(rate, 0.5, 1500, 8000),
        0,
        t => 0.5 * Math.exp(-t * 60)
      ),
  },
  /** Loose parts settle: eleven small knocks, ever softer. */
  rattle: {
    level: 0.2,
    make(rate) {
      const out = new Float32Array(Math.round(rate * 0.55))
      for (let i = 0; i < 11; i += 1)
        add(rate, out, tones(rate, 0.05, [1300 + 160 * (i % 3), 0.5, 90], [2600, 0.3, 120]), (i / 11) ** 0.8 * 0.4675, () => 1 - i / 11)
      return out
    },
  },
  /** A small device starts up: a run of rising blips, then a beep. */
  boot: {
    level: 0.08,
    make(rate) {
      const out = new Float32Array(Math.round(rate * 0.7))
      for (let i = 0; i < 26; i += 1)
        add(rate, out, tones(rate, 0.011, [520 + 34 * i, 1, 30]).map(Math.sign), i * 0.021, () => 0.55)
      return add(rate, out, tones(rate, 0.12, [1760, 1, 20]), 0.57, () => 1)
    },
  },
}
