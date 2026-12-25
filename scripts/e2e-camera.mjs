// The camera's zoom and the picture's position run as one motion, and nothing scrolls under a moving camera. Films a page
// of coloured boxes with a real Director and measures the finished video: while the zoom changes, a box's place has to
// follow it in a straight line, and stand still just after. Part of e2e.mjs; alone:
// `node -e "import('./scripts/e2e-camera.mjs').then(m => m.checkCameraInStep())"`, or with some of the names in `runs`.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cameraLegs } from '../dist/camera.js'
import { Director } from '../dist/director.js'
import { resolveMovement } from '../dist/movement.js'
import { launchChromium } from '../dist/setup.js'

const WIDTH = 960
/** How far from its line a box may be, and how much it may move while it should be still, in pixels of the video. */
const OFF = 3
const COLORS = { red: '#f00', green: '#0f0', blue: '#00f', cyan: '#0ff', magenta: '#f0f', yellow: '#ff0' }

/** A tall page. Each box is a button; `top` is in window heights, `left` in window widths. */
const page = ({ width, height }) => {
  const at = (top, left) => `left:${left * width}px;top:${top * height}px`
  const box = (id, top, left) => `<button id="${id}" style="${at(top, left)};background:${COLORS[id]}"></button>`
  return `<!doctype html><style>
    body { margin: 0; height: ${6 * height}px; background: #777 }
    button, input, #list { position: absolute; box-sizing: border-box; border: 0; padding: 0; outline: 0 }
    button { width: 200px; height: 100px } input { width: 200px; height: 40px }
    #list { width: 40%; height: 60%; overflow: auto; background: #888 } #list div { height: 2400px; position: relative }
  </style>
  ${box('magenta', 1.8, 0.1)}${box('cyan', 2.9, 0.6)}${box('red', 4.2, 0.6)}${box('yellow', 0.4, 0.5)}
  <div id="list" style="${at(5.2, 0.3)};height:${0.6 * height}px"><div><button id="blue" style="left:20px;top:1800px;background:#00f"></button></div></div>
  <input style="${at(3.5, 0.3)}">
  <script>
    const go = id => document.getElementById(id).getBoundingClientRect().top + scrollY - innerHeight / 2 + 50
    // The browser's own smooth scroll, and one that a script draws frame by frame.
    cyan.onclick = () => scrollTo({ top: go('red'), behavior: 'smooth' })
    red.onclick = () => {
      const [from, to, begin] = [scrollY, go('yellow'), performance.now()]
      const step = () => {
        const t = Math.min(1, (performance.now() - begin) / 500)
        scrollTo(0, from + (to - from) * t * t * (3 - 2 * t))
        if (t < 1) requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    }
    // The key itself scrolls whatever was clicked last.
    onkeydown = event => {
      if (event.key !== 'Home') return
      event.preventDefault()
      scrollTo({ top: 0, behavior: 'smooth' })
    }
  </script>`
}

const cases = {
  // Straight on to a target out of view, and from one to the next.
  async far(d) {
    const { page } = d
    await d.focus(page.locator('#magenta'))
    await d.click(page.locator('#magenta'))
    await d.focus(page.locator('#cyan'), 'medium')
    await d.hover(page.locator('#cyan'))
    d.wide()
    await d.click(page.locator('#magenta'))
    await d.frame(['#cyan'], 'close')
    await d.hold(300)
  },
  // Clicks that make the page scroll by itself, with a camera call right after them.
  async page(d) {
    const { page } = d
    await d.focus(page.locator('#cyan'), 'medium')
    await d.click(page.locator('#cyan'))
    await d.focus(page.locator('#red'), 'close')
    await d.click(page.locator('#red'))
    d.wide()
    await d.hold(1200)
  },
  // A list that scrolls inside the page, a field that gets the focus out of view, and a key that scrolls.
  async parts(d) {
    const { page } = d
    await d.focus(page.locator('#blue'))
    await d.click(page.locator('#blue'))
    d.wide()
    await d.type(page.locator('input'), 'typed', { click: false })
    await d.focus(page.locator('#red'), 'medium')
    await d.key('Home')
    await d.focus(page.locator('#yellow'), 'close')
    await d.hold(300)
  },
}

const wide = { width: 1280, height: 720 }
const runs = {
  steady: {},
  glide: { movement: 'glide' },
  snap: { movement: 'snap' },
  follow: { movement: 'follow' },
  square: { viewport: { width: 900, height: 900 } },
  vertical: { viewport: { width: 720, height: 1280 } },
  draft: { every: 6 },
  slowmo: { clock: 'slowmo' },
}

/** Where a box is in a frame, or nothing when it is not all in it. An edge is where a third of the box's width or height is. */
function find(frame, width, height, hex) {
  const want = [1, 2, 3].map(i => (hex[i] === 'f' ? 1 : 0))
  const cols = new Uint32Array(width)
  const rows = new Uint32Array(height)
  for (let y = 0, i = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1, i += 3)
      if (want[0] === +(frame[i] > 150) && want[1] === +(frame[i + 1] > 150) && want[2] === +(frame[i + 2] > 150)) {
        // Grey is none of them: a wanted channel is high and the others are low.
        if ((want[0] || frame[i] < 100) && (want[1] || frame[i + 1] < 100) && (want[2] || frame[i + 2] < 100)) {
          cols[x] += 1
          rows[y] += 1
        }
      }
  const span = counts => {
    const least = Math.max(...counts) / 3
    return least < 8 ? undefined : [counts.findIndex(n => n > least), counts.findLastIndex(n => n > least) + 1]
  }
  const [x, y] = [span(cols), span(rows)]
  if (!x || !y || x[0] < 2 || y[0] < 2 || x[1] > width - 2 || y[1] > height - 2) return
  return { size: x[1] - x[0], x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2 }
}

/** What is out of step in a video whose camera zooms along `legs`, one line for each leg that is. */
export function outOfStep(file, height, legs, fps = 60) {
  const args = ['-v', 'error', '-i', file, '-vf', `scale=${WIDTH}:${height}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']
  const problems = []
  for (const { start, duration, from, to } of legs) {
    if (Math.abs(from.zoom - to.zoom) < 0.01) continue
    // A few frames more after it, where the picture has to be still. A scroll may end just before it.
    const first = Math.max(0, Math.round(start * fps))
    const count = Math.round((duration + 0.06) * fps)
    const { stdout } = spawnSync('ffmpeg', ['-ss', String(first / fps), ...args.slice(0, -1), '-frames:v', String(count), '-'], { maxBuffer: 2 ** 31 })
    const bytes = WIDTH * height * 3
    const frames = Array.from({ length: Math.floor(stdout.length / bytes) }, (_, i) => stdout.subarray(i * bytes, (i + 1) * bytes))
    let seen = 0
    let worst = 0
    for (const hex of Object.values(COLORS)) {
      const track = frames.map(frame => find(frame, WIDTH, height, hex)).filter(Boolean)
      // Seen for only a part of the way, it still has to follow the zoom.
      if (track.length < (duration * fps) / 3) continue
      const sizes = track.map(box => box.size)
      if (Math.max(...sizes) - Math.min(...sizes) < 6) continue
      seen = Math.max(seen, track.length)
      for (const axis of ['x', 'y']) {
        // The straight line through where the box is over how large it is.
        const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length
        const [mz, mp] = [mean(sizes), mean(track.map(box => box[axis]))]
        const slope = track.reduce((sum, box) => sum + (box.size - mz) * (box[axis] - mp), 0) / track.reduce((sum, box) => sum + (box.size - mz) ** 2, 0)
        // The size is known to a pixel only, and a pixel of it can be a few of the place.
        const slack = OFF + Math.abs(slope) * 2
        worst = Math.max(worst, ...track.map(box => Math.abs(box[axis] - mp - slope * (box.size - mz)) - slack))
      }
    }
    const what = `zoom ${from.zoom.toFixed(2)} to ${to.zoom.toFixed(2)} at ${start.toFixed(2)} s`
    if (!seen) problems.push(`${what}: no box to measure`)
    else if (worst > 0) problems.push(`${what}: position up to ${(worst + OFF).toFixed(0)} px out of step with the zoom`)
  }
  return problems
}

export async function checkCameraInStep(names = Object.keys(runs)) {
  const dir = mkdtempSync(join(tmpdir(), 'evertake-camera-'))
  const failures = []
  try {
    for (const name of names) {
      const { viewport = wide, movement, clock = 'frames', every } = runs[name]
      const height = Math.round((WIDTH * viewport.height) / viewport.width / 2) * 2
      const browser = await launchChromium(clock === 'slowmo')
      for (const [scene, run] of Object.entries(cases)) {
        const started = Date.now()
        const context = await browser.newContext({ viewport }) // the keycaps are drawn in a page of their own
        const tab = await context.newPage()
        const style = resolveMovement(movement)
        await Director.prepare(tab, style)
        await tab.setContent(page(viewport))
        const d = new Director(tab, join(dir, name, scene), { clock, every, movement: style, captions: false, capture: { width: WIDTH, maxScale: 1 } })
        const file = join(dir, `${name}-${scene}.mp4`)
        await d.start()
        await run(d)
        const end = await d.stop()
        await d.encode(file, end, { width: WIDTH, crf: 12, preset: 'veryfast', cover: false })
        const legs = cameraLegs(d.moves, d.timewarp([...d.frames].sort((a, b) => a.time - b.time)), d.motion)
        const problems = outOfStep(file, height, legs, 60 / (every ?? 1))
        if (d.slips?.length) problems.push(`scrolled under the camera at ${d.slips.map(at => at.toFixed(2)).join(', ')} s`)
        failures.push(...problems.map(problem => `${name}, ${scene}: ${problem}`))
        console.log(`camera in step, ${name}, ${scene}: ${problems.length ? 'NO' : 'ok'}, ${legs.length} moves, ${((Date.now() - started) / 1000).toFixed(0)} s`)
        await context.close()
      }
      await browser.close()
    }
  } finally {
    if (process.env.KEEP) console.log(dir)
    else rmSync(dir, { recursive: true, force: true })
  }
  if (failures.length) throw new Error(`the camera's zoom and position are out of step\n${failures.join('\n')}`)
}
