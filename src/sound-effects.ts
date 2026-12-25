/**
 * The built-in sound effects, computed from damped tones and filtered noise: the same samples every time. Their loudest
 * sample is set when they are mixed, so levels here only weigh a sound's parts against each other.
 */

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

/** Adds `part` to `into`, `seconds` in, each sample times `level(t)`. */
function add(rate: number, into: Float32Array, part: Float32Array, seconds: number, level: (t: number) => number) {
  const start = Math.round(seconds * rate)
  for (let i = 0; i < part.length && start + i < into.length; i += 1) into[start + i] += part[i] * level(i / rate)
  return into
}

export const SOUND_EFFECTS: Record<string, (rate: number) => Float32Array> = {
  /** Something flies past: noise that swells and falls, its high part first. */
  whoosh(rate) {
    const out = new Float32Array(Math.round(rate * 0.8))
    const bands = [[180, 500, 0.9], [400, 1100, 0.7], [800, 2200, 0.45]]
    bands.forEach(([low, high, level], i) =>
      add(rate, out, noise(rate, 0.8, low, high), 0, t => level * Math.exp(-(((t - 0.24 + 0.07 * i) / (0.19 - 0.05 * i)) ** 2)))
    )
    // From and to silence.
    return out.map((value, i) => value * Math.min(1, i / rate / 0.03, (out.length - i) / rate / 0.1))
  },
  /** Something solid lands or snaps into place. */
  thunk: rate =>
    add(rate, tones(rate, 0.35, [74, 0.9, 17], [149, 0.4, 26], [410, 0.16, 50]), noise(rate, 0.35, 700, 4200), 0, t => 0.5 * Math.exp(-t * 70)),
  /** A knock on metal. */
  metal: rate =>
    add(
      rate,
      tones(rate, 0.5, [930, 0.22, 22], [1710, 0.16, 27], [2890, 0.12, 34], [4470, 0.07, 44], [120, 0.5, 30]),
      noise(rate, 0.5, 1500, 8000),
      0,
      t => 0.5 * Math.exp(-t * 60)
    ),
  /** Loose parts settle: eleven small knocks, ever softer. */
  rattle(rate) {
    const out = new Float32Array(Math.round(rate * 0.55))
    for (let i = 0; i < 11; i += 1)
      add(rate, out, tones(rate, 0.05, [1300 + 160 * (i % 3), 0.5, 90], [2600, 0.3, 120]), (i / 11) ** 0.8 * 0.4675, () => 1 - i / 11)
    return out
  },
  /** A small device starts up: a run of rising blips, then a beep. */
  boot(rate) {
    const out = new Float32Array(Math.round(rate * 0.7))
    for (let i = 0; i < 26; i += 1)
      add(rate, out, tones(rate, 0.011, [520 + 34 * i, 1, 30]).map(Math.sign), i * 0.021, () => 0.55)
    return add(rate, out, tones(rate, 0.12, [1760, 1, 20]), 0.57, () => 1)
  },
}
