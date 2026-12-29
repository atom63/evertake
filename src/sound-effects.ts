/**
 * The built-in sound effects, computed from damped tones and filtered noise: the same samples every time. Their loudest
 * sample is set when they are mixed, so levels inside a sound only weigh its parts against each other.
 */

export interface SoundEffect {
  /**
   * Its peak level unless a video asks for another. Two sounds with the same peak can be 20 dB apart to the ear (a long
   * tone against a short tick), so each has its own: the small ones about as loud as the click, the big ones above it.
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

/** Noise between `low` and `high` Hz: white noise through a high-pass and a low-pass (RBJ biquads). */
function noise(rate: number, seconds: number, low: number, high: number) {
  let seed = 1
  const out = samples(rate, seconds, () => (seed = (seed * 16_807) % 2_147_483_647) / 1_073_741_823.5 - 1)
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

/** A smooth rise to 1 at `attack` seconds and fall back to 0 at `seconds`, without a corner to hear. */
const swell = (attack: number, seconds: number) => (t: number) =>
  t < attack ? Math.sin((Math.PI / 2) * (t / attack)) ** 2 : Math.cos((Math.PI / 2) * Math.min(1, (t - attack) / (seconds - attack))) ** 2

/** A tone that moves from one pitch to another, most of the way early on, with a trace of its octave. */
const bend = (rate: number, seconds: number, from: number, to: number, settle: number) =>
  samples(rate, seconds, t => {
    const turns = to * t + ((from - to) / settle) * (1 - Math.exp(-t * settle))
    return Math.sin(2 * Math.PI * turns) + 0.12 * Math.sin(4 * Math.PI * turns)
  })

/** Adds `part` to `into`, `seconds` in, each sample times `level(t)`. */
function add(rate: number, into: Float32Array, part: Float32Array, seconds: number, level: (t: number) => number) {
  const start = Math.round(seconds * rate)
  for (let i = 0; i < part.length && start + i < into.length; i += 1) into[start + i] += part[i] * level(i / rate)
  return into
}

export const SOUND_EFFECTS: Record<string, SoundEffect> = {
  /** A small transition, barely there: a low breath of air, no hiss. */
  air: {
    level: 0.1,
    make: rate => add(rate, new Float32Array(Math.round(rate * 0.38)), noise(rate, 0.38, 250, 900), 0, swell(0.12, 0.38)),
  },
  /** A small, quick transition: a light brush, like a sleeve over paper. */
  brush: {
    level: 0.1,
    make: rate => add(rate, new Float32Array(Math.round(rate * 0.2)), noise(rate, 0.2, 1400, 3800), 0, swell(0.05, 0.2)),
  },
  /** A small transition with a pitch: a soft tone that slides up a little. */
  glide: {
    level: 0.05,
    make: rate => add(rate, new Float32Array(Math.round(rate * 0.3)), bend(rate, 0.3, 294, 440, 14), 0, swell(0.06, 0.3)),
  },
  /** Something small arrives: a round fingertip tap. */
  tap: {
    level: 0.16,
    make: rate => tones(rate, 0.14, [262, 1, 42], [524, 0.3, 62], [1048, 0.08, 95]).map((value, i) => value * Math.min(1, i / rate / 0.002)),
  },
  /** Something small appears: a soft bubble. */
  pop: {
    level: 0.1,
    make: rate => add(rate, new Float32Array(Math.round(rate * 0.1)), bend(rate, 0.1, 330, 620, 45), 0, swell(0.008, 0.1)),
  },
  /** One step of a slider or a list: a tiny dry tick. */
  tick: {
    level: 0.2,
    make: rate => tones(rate, 0.03, [1150, 1, 230], [2300, 0.25, 330]).map((value, i) => value * Math.min(1, i / rate / 0.0008)),
  },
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
