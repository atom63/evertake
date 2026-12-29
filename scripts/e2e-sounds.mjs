// Sounds on the page's actions: each is heard on the frame that shows its action, the same way every time, and a wrong
// name stops the scene. Part of e2e.mjs; alone: `node -e "import('./scripts/e2e-sounds.mjs').then(m => m.checkSounds())"`.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Director } from '../dist/director.js'
import { hasSound } from '../dist/ffmpeg.js'
import { launchChromium } from '../dist/setup.js'
import { builtInClick, loadSound, SOUND_RATE, toWav } from '../dist/sound.js'

const FPS = 60
const SIZE = { width: 320, height: 200 }

/**
 * A page that turns from black to white and back on each action, and asks for a sound with it: on a press, from a timer,
 * from an animation frame, with a delay, and from a link's click that takes the page away.
 */
const PAGE = `<!doctype html><title>sounds</title><style>body { margin: 0; height: 200px; background: #000 }
a { position: absolute; left: 0; top: 0; width: 60px; height: 60px }</style><body><a href="/next"></a><script>
let white = false
const flip = () => { white = !white; document.body.style.background = white ? '#fff' : '#000' }
const snap = options => window.evertake?.sound('snap', options)
const act = () => { flip(); snap() }
addEventListener('mousedown', e => { if (e.target.localName !== 'a') act() })
document.querySelector('a').addEventListener('click', () => snap())
if (location.pathname === '/next') flip()
snap() // while the page loads: heard only when that is filmed
</script>`

/** Records it, and returns when the picture flips and when the track has a peak, both in seconds. */
async function record(clock, run, { captions = false, slowmo } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'evertake-sounds-'))
  const server = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE))
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const browser = await launchChromium(false)
  try {
    // One sample between silences: where it is in the video is not a matter of taste.
    const snap = new Float32Array(SOUND_RATE / 10)
    snap[2000] = 1
    writeFileSync(join(dir, 'snap.wav'), toWav(snap))
    const page = await (await browser.newContext({ viewport: SIZE })).newPage()
    await Director.prepare(page, undefined, { click: 'none' })
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    const d = new Director(page, dir, {
      clock,
      slowmo,
      captions,
      pointer: { click: 'none' },
      cursor: { x: 200, y: 150 },
      sounds: { snap: join(dir, 'snap.wav') },
      capture: { width: SIZE.width, maxScale: 1 },
    })
    await d.start()
    await run(d, page)
    const file = join(dir, 'out.mp4')
    await d.encode(file, await d.stop(), { width: SIZE.width, preset: 'ultrafast', cover: false })
    const read = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-i', file, ...args, '-'], { maxBuffer: 2 ** 28 })
    // The mean grey of a part at the right, clear of the cursor and a caption, frame by frame.
    const grey = read('-vf', 'crop=iw/4:ih/4:iw*3/4:ih/4,scale=1:1:flags=area', '-pix_fmt', 'gray', '-f', 'rawvideo')
    const flips = []
    for (let i = 1; i < grey.length; i += 1) if (grey[i] > 127 !== grey[i - 1] > 127) flips.push(i / FPS)
    const pcm = hasSound(file) ? read('-map', '0:a', '-f', 's16le') : Buffer.alloc(0)
    const peaks = []
    for (let i = 0; i < pcm.length / 2; i += 1)
      if (Math.abs(pcm.readInt16LE(i * 2)) > 2500 && !(i / SOUND_RATE - peaks.at(-1) < 0.02)) peaks.push(i / SOUND_RATE)
    return { flips, peaks, pcm }
  } finally {
    await browser.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

const everyWay = async (d, page) => {
  await d.hold(500)
  await d.press() // on the press
  await d.hold(400)
  await page.evaluate(() => void setTimeout(act, 333)) // between two frames
  await d.hold(700)
  await page.evaluate(() => void requestAnimationFrame(act))
  await d.hold(400)
  await page.evaluate(() => (setTimeout(flip, 210), snap({ delay: 0.21, volume: 0.9 })))
  await d.hold(500)
  await d.sound('snap')
  await page.evaluate(() => flip())
  await d.hold(400)
  await d.click(page.locator('a')) // the sound of a click that leaves the page
  await page.waitForURL('**/next')
  await d.hold(500)
}

/** A sound after captions that take a while to read, and one that goes with nothing seen, a second before a flip. */
const apart = async (d, page) => {
  d.caption('One two')
  d.caption('Three four')
  await d.sound('snap')
  await page.evaluate(() => flip())
  await d.hold(500)
  await page.evaluate(() => snap({ delay: 0.5 }))
  await d.hold(1500)
  await page.evaluate(() => flip())
  await d.hold(300)
}

export async function checkSounds(clock = 'frames') {
  const failures = []
  const first = await record(clock, everyWay)
  const { flips, peaks } = first
  const say = times => times.map(time => time.toFixed(3)).join(', ')
  // The first five go with a flip each. Then the link: its click, and the next page as it loads.
  if (flips.length < 5 || peaks.length < 6) failures.push(`${flips.length} flips and ${peaks.length} sounds`)
  const late = clock === 'frames' ? 0.001 : 2 / FPS
  for (let i = 0; i < 5; i += 1)
    if (!(Math.abs(peaks[i] - flips[i]) <= late)) failures.push(`action ${i + 1} is seen at ${flips[i]} s and heard at ${peaks[i]} s`)
  const rest = await record(clock, apart, { captions: {} })
  // What a scene does between two frames shows on the next one; a delay ends on its own.
  const off = [rest.peaks[0] - rest.flips[0], rest.flips[1] - rest.peaks[1] - 1 - 1 / FPS]
  if (!off.every(by => Math.abs(by) <= (clock === 'frames' ? 0.001 : 0.1)))
    failures.push(`with captions, and with nothing seen: flips ${say(rest.flips)}, sounds ${say(rest.peaks)}`)
  if (clock === 'frames') {
    const second = await record(clock, everyWay)
    if (!first.pcm.equals(second.pcm)) failures.push(`another run sounds different: ${say(peaks)}, then ${say(second.peaks)}`)
    const quiet = await record(clock, d => d.hold(200))
    if (quiet.pcm.length) failures.push('a scene without sounds has a track')
    // A file under a built-in's name is the project's own sound, at a file's level. Reading it takes ffmpeg.
    const dir = mkdtempSync(join(tmpdir(), 'evertake-sounds-'))
    const thunk = join(dir, 'thunk.wav')
    writeFileSync(thunk, toWav(builtInClick()))
    const { volume } = loadSound('thunk', { thunk })
    rmSync(dir, { recursive: true, force: true })
    if (volume !== 0.5) failures.push(`a file named after a built-in sound plays at ${volume}`)
  }
  if (clock === 'slowmo') {
    // A small page is captured faster than the list of pictures can hold; the picture must not fall behind for it.
    const dense = async d => {
      for (let i = 0; i < 2; i += 1) {
        await d.hold(300)
        await d.press()
      }
      await d.hold(200)
    }
    const { flips, peaks } = await record(clock, dense, { slowmo: 16 })
    if (!(Math.abs(peaks[1] - flips[1]) <= late)) failures.push(`captured fast: flips ${say(flips)}, sounds ${say(peaks)}`)
  }
  const wrong = await record(clock, async (d, page) => {
    await page.evaluate(() => window.evertake.sound('snpa'))
    await d.hold(200)
  }).catch(error => String(error))
  if (!/no sound "snpa"/.test(wrong)) failures.push(`a wrong name: ${wrong}`)
  if (failures.length) throw new Error(`sounds (${clock})\n${failures.join('\n')}\nflips ${say(flips)}\nsounds ${say(peaks)}`)
  console.log(`sounds (${clock}): on their frames, at ${say(peaks)} s`)
}
