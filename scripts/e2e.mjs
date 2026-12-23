// End-to-end check: records the example for real (Chromium + ffmpeg) and checks every video it writes.
// Run after `pnpm build`. CI runs it on every push; locally it needs Playwright's Chromium (or CHROMIUM_PATH).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bandHeight, frameLayout } from '../dist/index.js'
import { checkCursorInShot } from './e2e-cursor.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const example = join(root, 'examples/basic')
const bin = join(root, 'bin/evertake.mjs')
const out = join(example, 'demos/preview')

const run = args => execFileSync(process.execPath, [bin, ...args], { cwd: example, stdio: 'inherit' })
await checkCursorInShot()
const manifest = join(example, 'demos/manifest.json')
run(['--preview', 'rings', 'divider', 'details', '--manifest', manifest])
// Each scene fails if the page did not get its drag, file or keys, and the cursor may never leave the shot.
{
  const result = spawnSync(process.execPath, [bin, '--preview', '--click-sound', 'board', 'palette'], { cwd: example, encoding: 'utf8' })
  process.stdout.write(result.stdout + result.stderr)
  if (result.status !== 0) process.exit(1)
  if (result.stderr.includes('out of the shot')) throw new Error('board or palette: the cursor left the shot')
}
// A draft films one frame in six of the same run: as long as the preview, with a storyboard and its beats. A caption the
// script ends too soon stays up until it can be read.
{
  const config = join(example, 'demos/hurried.config.mjs')
  writeFileSync(
    config,
    `import base from '../demo.config.ts'
const [rings] = base.scenes
const run = async d => {
  d.caption('Read me before I go')
  await d.click(d.page.locator('#word'))
  d.caption('Next')
  await d.hold(1500)
}
export default { ...base, scenes: [rings, { ...rings, id: 'hurried', run, styles: {} }] }
`
  )
  const result = spawnSync(process.execPath, [bin, '--draft', '--config', config, 'rings', 'hurried'], { cwd: example, encoding: 'utf8' })
  process.stdout.write(result.stdout + result.stderr)
  if (result.status !== 0) process.exit(1)
  const draft = join(example, 'demos/draft/rings.mp4')
  if (Math.abs(probe(draft).seconds - probe(join(out, 'rings.mp4')).seconds) > 0.2) throw new Error('the draft is not as long as the preview')
  run(['sheet', draft, draft.replace('.mp4', '.grid.jpg')])
  if (!existsSync(draft.replace('.mp4', '.sheet.jpg'))) throw new Error('the draft has no storyboard')
  if (!/ s  click /.test(result.stdout)) throw new Error('the draft names no beats')
  if (!/"Read me before I go" stays up \d\.\d s longer/.test(result.stdout) || /to read/.test(result.stderr)) throw new Error('a hurried caption was not held')
}
// At full quality, where the page's pixel ratio is 2: the scene checks it stays 2, across two pages.
run(['--out', join(example, 'demos/final'), 'pages'])
// The realistic example: signs in and resets its data in setup. Its scenes check what the app did.
{
  const cwd = join(root, 'examples/shortlist')
  const result = spawnSync(process.execPath, [bin, '--preview'], { cwd, encoding: 'utf8' })
  process.stdout.write(result.stdout + result.stderr)
  if (result.status !== 0) process.exit(1)
  if (result.stderr.includes('out of the shot')) throw new Error('shortlist: the cursor left the shot')
}
run(['--preview', '--style', 'spec', 'rings'])
run(['--preview', '--style', 'vertical', '--gif', 'rings'])
run(['--preview', '--style', 'square', '--look', 'steps', 'rings', 'divider'])
const posterOut = join(example, 'demos/poster')
run(['--preview', '--look', 'poster', '--accent', '#2453d6', '--cursor', 'touch', '--click', 'ink', '--out', posterOut, 'rings'])
const browserOut = join(example, 'demos/browser')
run(['--preview', '--frame', 'browser', '--click-sound', '--out', browserOut, 'rings'])

// Pull request mode: pretend the head branch changed `details` (its video swapped for `rings`), broke `divider`
// and added nothing. `evertake pr` must lay `details` side by side, report `divider` and pass `rings`.
const base = JSON.parse(readFileSync(manifest, 'utf8'))
const head = structuredClone(base)
const rings = head.scenes.find(scene => scene.id === 'rings')
Object.assign(head.scenes.find(scene => scene.id === 'details'), { file: rings.file, seconds: rings.seconds })
Object.assign(head.scenes.find(scene => scene.id === 'divider'), {
  status: 'failed',
  error: 'locator.click: Timeout 5000ms exceeded',
  file: undefined,
})
const headManifest = join(example, 'demos/manifest.head.json')
writeFileSync(headManifest, JSON.stringify(head))
const prOut = join(example, 'demos/pr')
run(['pr', '--head', headManifest, '--base', manifest, '--out', prOut, '--media-url', 'https://example.test/pr'])

/** The first video stream's width, height, frame rate and the file's length. */
function probe(file) {
  const json = JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file],
      { encoding: 'utf8' }
    )
  )
  const video = json.streams.find(stream => stream.codec_type === 'video')
  const [num, den] = video.r_frame_rate.split('/').map(Number)
  return {
    width: video.width,
    height: video.height,
    fps: num / den,
    seconds: Number(json.format.duration),
    codec: video.codec_name,
  }
}

/** SSIM of two moments of a video, parsed from ffmpeg's stderr. */
function same(file, a, b) {
  const result = spawn('ffmpeg', [
    '-v', 'info', '-ss', String(a), '-i', file, '-ss', String(b), '-i', file,
    // The middle 60 %: always inside the frame's window, so a still background can't lift the score. One frame per
    // input by `trim`, not `-frames:v 1` on the output: with that, ffmpeg 9 often stopped before ssim paired the two
    // and printed no score (14 of 40 runs on the same file).
    '-lavfi',
    '[0:v]trim=end_frame=1,crop=iw*0.6:ih*0.6[a];[1:v]trim=end_frame=1,crop=iw*0.6:ih*0.6[b];[a][b]ssim',
    '-f', 'null', '-',
  ])
  const match = /All:([\d.]+)/.exec(result)
  if (!match) throw new Error(`no SSIM for ${file}`)
  return Number(match[1])
}

/** The RGB of one pixel of a video at `seconds`. */
function pixel(file, seconds, x, y) {
  const bytes = execFileSync('ffmpeg', [
    '-v', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1',
    '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
  ])
  return [...bytes.subarray(0, 3)]
}
const near = (got, want, tolerance = 10) => got.every((value, i) => Math.abs(value - want[i]) <= tolerance)
const hex = rgb => `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** Runs a command and returns its stderr, where ffmpeg writes filter summaries. */
function spawn(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr}`)
  return result.stderr
}

const expected = [
  { file: 'rings.mp4', width: 960, height: 540, min: 8, max: 30, srt: true },
  { file: 'rings.spec.mp4', width: 960, height: 960, min: 8, max: 30, srt: true },
  { file: 'rings.square.mp4', width: 960, height: 960, min: 8, max: 30, srt: true },
  { file: 'rings.vertical.mp4', width: 540, height: 960, min: 8, max: 30, srt: true, gif: true },
  { file: 'board.mp4', width: 960, min: 6, max: 20, srt: true },
  { file: 'palette.mp4', width: 960, min: 4, max: 20, srt: true },
  { file: 'divider.mp4', width: 960, min: 4, max: 30, srt: false },
  { file: 'details.mp4', width: 960, min: 6, max: 40, srt: true },
]

const failures = []
for (const want of expected) {
  const file = join(out, want.file)
  if (!existsSync(file)) {
    failures.push(`${want.file}: not written`)
    continue
  }
  const got = probe(file)
  if (got.codec !== 'h264') failures.push(`${want.file}: codec ${got.codec}, want h264`)
  if (got.width !== want.width) failures.push(`${want.file}: ${got.width} px wide, want ${want.width}`)
  if (got.height % 2) failures.push(`${want.file}: odd height ${got.height}`)
  if (want.height && got.height !== want.height)
    failures.push(`${want.file}: ${got.height} px tall, want ${want.height}`)
  if (want.gif && !existsSync(file.replace(/\.mp4$/, '.gif'))) failures.push(`${want.file}: no .gif`)
  if (Math.abs(got.fps - 60) > 0.01) failures.push(`${want.file}: ${got.fps} fps, want 60`)
  if (got.seconds < want.min || got.seconds > want.max)
    failures.push(`${want.file}: ${got.seconds.toFixed(1)} s, want ${want.min}–${want.max} s`)
  if (!existsSync(file.replace(/\.mp4$/, '.jpg'))) failures.push(`${want.file}: no cover`)
  if (want.srt && !existsSync(file.replace(/\.mp4$/, '.srt'))) failures.push(`${want.file}: no .srt`)
  // The picture must move: a quarter in and three quarters in are different pictures.
  const score = same(file, got.seconds * 0.25, got.seconds * 0.75)
  if (score > 0.985) failures.push(`${want.file}: frames at 25% and 75% look the same (SSIM ${score})`)
  console.log(
    `${want.file}: ${got.width}×${got.height}, ${got.fps} fps, ${got.seconds.toFixed(1)} s, SSIM 25/75% ${score.toFixed(3)}`
  )
}

// Looks: poster's ground is the accent. Frames: --frame browser puts the page on a flat #eceef1 ground.
{
  const poster = pixel(join(posterOut, 'rings.mp4'), 1, 3, 3)
  if (!near(poster, [0x24, 0x53, 0xd6], 8)) failures.push(`look poster: corner ${hex(poster)}, want ~#2453d6`)
  const browserFile = join(browserOut, 'rings.mp4')
  if (!existsSync(browserFile)) failures.push('frame browser: rings.mp4 not written')
  else {
    const ground = pixel(browserFile, 1, 3, 3)
    if (!near(ground, [0xec, 0xee, 0xf1])) failures.push(`frame browser: corner ${hex(ground)}, want ~#eceef1`)
    // The bar sits right above the page: sample it a quarter of the way along, halfway down.
    const even = n => Math.round(n / 2) * 2
    const heightOf = w => even((w * 900) / 1440) + even((bandHeight(900) * w) / 1440)
    const { window: win, bar } = frameLayout('browser', { width: 960, height: heightOf(960) }, heightOf)
    const barColour = pixel(browserFile, 1, Math.round(win.x + win.width / 4), Math.round(win.y + bar / 2))
    if (!near(barColour, [0xf4, 0xf4, 0xf5])) failures.push(`frame browser: bar ${hex(barColour)}, want ~#f4f4f5`)
    if (probe(browserFile).width !== 960) failures.push('frame browser: not 960 px wide')
    console.log(`ground: poster ${hex(poster)}, browser frame corner ${hex(ground)}`)
  }
}

// Sound: none unless asked for; with --click-sound, one click for each of the scene's three presses.
{
  const audio = file =>
    execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', file], {
      encoding: 'utf8',
    }).trim()
  if (audio(join(out, 'rings.mp4'))) failures.push('sound: rings.mp4 has audio by default')
  const file = join(browserOut, 'rings.mp4')
  if (audio(file) !== 'aac') failures.push(`sound: --click-sound wrote "${audio(file)}", want aac`)
  else {
    const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a', '-ar', '8000', '-f', 's16le', '-'], {
      maxBuffer: 64 * 1024 * 1024,
    })
    const clicks = []
    for (let i = 0; i < pcm.length / 2; i += 1)
      if (Math.abs(pcm.readInt16LE(i * 2)) > 3000 && !(i / 8000 - clicks.at(-1) < 0.2)) clicks.push(i / 8000)
    if (clicks.length !== 3) failures.push(`sound: ${clicks.length} clicks in rings.mp4, want 3`)
    console.log(`sound: clicks at ${clicks.map(time => time.toFixed(2)).join(', ')} s`)
  }
}

const summary = JSON.parse(readFileSync(join(prOut, 'summary.json'), 'utf8'))
const statusOf = id => summary.rows.find(row => row.id === id)?.status
for (const [id, want] of [['rings', 'unchanged'], ['details', 'changed'], ['divider', 'broken']])
  if (statusOf(id) !== want) failures.push(`pr: ${id} is ${statusOf(id)}, want ${want}`)
const compare = join(prOut, 'details.compare.mp4')
if (!existsSync(compare)) failures.push('pr: no details.compare.mp4')
else {
  const got = probe(compare)
  if (got.width !== 1280 || got.codec !== 'h264') failures.push(`pr: details.compare.mp4 ${got.width} px ${got.codec}`)
  console.log(`pr details.compare.mp4: ${got.width}×${got.height}, ${got.seconds.toFixed(1)} s`)
}
for (const file of ['details.compare.gif', 'details.compare.jpg', 'comment.md'])
  if (!existsSync(join(prOut, file))) failures.push(`pr: no ${file}`)

if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log('✓ e2e: every example video renders and moves; frames draw; clicks sound; pr mode compares, reports and passes')
