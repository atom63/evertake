// The cursor stays in a zoomed shot, on both clocks: films a blank page with a real Director and checks where the
// cursor was. Part of e2e.mjs; alone: `node -e "import('./scripts/e2e-cursor.mjs').then(m => m.checkCursorInShot())"`.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ARROW, shotRect } from '../dist/camera.js'
import { Director } from '../dist/director.js'
import { launchChromium } from '../dist/setup.js'

const viewport = { width: 1440, height: 900 }
const middle = { x: 720, y: 450 }
const shot = shotRect({ zoom: 1.73, cx: 0.5, cy: 0.5 }, viewport)

const cases = {
  // The camera leaves a resting cursor behind.
  async rest(d) {
    await d.focus({ x: 300, y: 250 }, 1.73)
    await d.hold(1300)
  },
  // Moves along the top edge, where the arc would swing out.
  async arc(d) {
    await d.focus(middle, 1.73)
    await d.hold(900)
    await d.moveTo(shot.right - 60, shot.top + 4)
    await d.moveTo(shot.left + 60, shot.top + 4)
    await d.moveTo(shot.right - 60, shot.top + 4)
  },
  // Just inside the right edge: the point is in shot, the arrow is not.
  async edge(d) {
    await d.focus(middle, 1.73)
    await d.hold(900)
    await d.moveTo(shot.right - 2, 450)
    await d.hold(900)
  },
  // Straight on to a far target while the camera is still going in.
  async early(d) {
    await d.focus({ x: 300, y: 250 }, 1.73)
    await d.moveTo(1300, 800)
    await d.press()
    await d.focus({ x: 200, y: 200 }, 1.44)
    await d.moveTo(200, 200)
    await d.hold(900)
  },
}

export async function checkCursorInShot(clocks = ['frames', 'slowmo']) {
  const dir = mkdtempSync(join(tmpdir(), 'evertake-cursor-'))
  const failures = []
  const { warn } = console
  let label = ''
  console.warn = message => failures.push(`${label}: ${String(message).trim()}`)
  try {
    for (const clock of clocks) {
      const browser = await launchChromium(clock === 'slowmo')
      for (const [name, run] of Object.entries(cases)) {
        label = `${clock} ${name}`
        const started = Date.now()
        const page = await browser.newPage({ viewport })
        await Director.prepare(page)
        await page.setContent('<body style="margin:0;height:900px;background:#eee">')
        const d = new Director(page, join(dir, `${clock}-${name}`), { clock, slowmo: 2, captions: false, capture: { width: 480, maxScale: 1 } })
        await d.start()
        await run(d)
        const end = await d.stop()
        await d.encode(join(dir, `${clock}-${name}.mp4`), end)
        const last = shotRect(d.camera, viewport)
        if (d.x < last.left || d.y < last.top || d.x > last.right - ARROW + 1 || d.y > last.bottom - ARROW + 1)
          failures.push(`${label}: ends at ${d.x.toFixed()}, ${d.y.toFixed()}, not wholly in the shot`)
        console.log(`cursor in shot, ${label}: ${((Date.now() - started) / 1000).toFixed(0)} s`)
        await page.close()
      }
      await browser.close()
    }
  } finally {
    console.warn = warn
    rmSync(dir, { recursive: true, force: true })
  }
  if (failures.length) throw new Error(`the cursor left the shot\n${failures.join('\n')}`)
  console.log(`cursor in shot: ok on clock ${clocks.join(' and ')}`)
}
