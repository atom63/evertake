// End-to-end check: records the example for real (Chromium + ffmpeg) and checks every video it writes.
// Run after `pnpm build`. CI runs it on every push; locally it needs Playwright's Chromium (or CHROMIUM_PATH).
import { execFileSync, spawn as start, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bandHeight, frameLayout } from '../dist/index.js'
import { lookLayout, lookPage, renderLook, STAGES } from '../dist/look.js'
import { LOOKS } from '../dist/looks/index.js'
import { launchChromium } from '../dist/setup.js'
import { checkCameraInStep } from './e2e-camera.mjs'
import { checkCursorInShot } from './e2e-cursor.mjs'
import { checkPageTime } from './e2e-page-time.mjs'
import { checkSounds } from './e2e-sounds.mjs'
import { checkPageStyles } from './e2e-styles.mjs'
import { checkStartTimes } from './e2e-timeline.mjs'
import { checkVideos } from './e2e-videos.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const example = join(root, 'examples/basic')
const bin = join(root, 'bin/evertake.mjs')
const out = join(example, 'demos/preview')

/** Runs evertake and resolves to what it printed, which is shown in one piece: runs go side by side. */
const run = (args, cwd = example) =>
  new Promise((done, fail) => {
    const started = Date.now()
    const child = start(process.execPath, [bin, ...args], { cwd })
    const said = { stdout: '', stderr: '' }
    for (const stream of ['stdout', 'stderr']) child[stream].setEncoding('utf8').on('data', text => (said[stream] += text))
    child.on('error', fail).on('close', code => {
      const what = `evertake ${args.join(' ')}`
      console.log(`${what} (${((Date.now() - started) / 1000).toFixed(0)} s)\n${said.stdout}${said.stderr}`)
      if (code === 0) done(said)
      else fail(new Error(`${what} exited ${code}`))
    })
  })
/** Each scene fails if the page did not get its drag, file or keys, and the cursor may never leave the shot. */
const inShot = ({ stderr }) => {
  if (stderr.includes('out of the shot')) throw new Error('the cursor left the shot')
}
const manifest = join(example, 'demos/manifest.json')
const draft = join(example, 'demos/draft/rings.mp4')
const posterOut = join(example, 'demos/poster')
const browserOut = join(example, 'demos/browser')

// A draft films one frame in six of the same run: as long as the preview, with a storyboard and its beats. A caption the
// script ends too soon stays up until it can be read.
const drafts = async () => {
  const config = join(example, 'demos/hurried.config.mjs')
  mkdirSync(dirname(config), { recursive: true })
  writeFileSync(
    config,
    `import base from '../demo.config.ts'
const [rings] = base.scenes
const run = async d => {
  d.caption('Read me before I go')
  await d.click(d.page.locator('#word'))
  d.caption('Next')
  const before = d.now()
  await d.mark(d.page.locator('#word'), 'word')
  if (d.now() - before < 0.1) throw new Error('the mark came up during the caption before its own')
  await d.hold(1500)
}
// An app that allows no inline styles: what evertake draws keeps its own.
const strict = async page => {
  const headers = { 'content-security-policy': "default-src 'self'" }
  const body = '<!doctype html><button>Press</button>'
  await page.route('http://strict.test/', route => route.fulfill({ contentType: 'text/html', headers, body }))
  await page.goto('http://strict.test/')
}
const press = async d => {
  await d.click(d.page.locator('button'))
  const drawn = await d.page.evaluate(() => getComputedStyle(window.__demoLayer.querySelector('#demo-cursor')).position)
  if (drawn !== 'fixed') throw new Error("the page's policy kept the cursor's styles out")
}
// A list that scrolls beside others, in a page that scrolls too: only the one with the target may move, at any camera.
const lists = async page => {
  const list = i => \`<ul id="list\${i}" style="left:\${i * 25}%">\${'<li>Row</li>'.repeat(60)}<li><button>Pick \${i}</button></li></ul>\`
  const css = 'body { margin: 0; height: 3000px } ul { position: absolute; top: 60px; width: 24%; height: 75vh; margin: 0; overflow: auto } li { height: 40px }'
  await page.setContent(\`<!doctype html><style>\${css}</style>\${[0, 1, 2, 3].map(list).join('')}\`)
}
const pick = shot => async d => {
  if (shot) await d.focus(d.page.locator('#list2 li').nth(3), shot)
  await d.hold(1200)
  await d.click(d.page.getByRole('button', { name: 'Pick 2' }))
  const moved = await d.page.evaluate(() => [scrollY, ...[...document.querySelectorAll('ul')].map(list => list.scrollTop)].map(Boolean))
  if (String(moved) !== 'false,false,false,true,false') throw new Error('a wheel over a list scrolled something else: ' + moved)
}
export default {
  ...base,
  scenes: [
    { id: 'lists', title: 'Lists', setup: lists, run: pick() },
    { id: 'lists-close', title: 'Lists, close', setup: lists, run: pick('close') },
    rings,
    { ...rings, id: 'hurried', run, styles: {} },
    { id: 'strict', title: 'Strict', setup: strict, run: press },
  ],
}
`
  )
  const { stdout, stderr } = await run(['--draft', '--config', config, 'rings', 'hurried', 'strict', 'lists', 'lists-close'])
  await run(['sheet', draft, draft.replace('.mp4', '.grid.jpg')])
  if (!existsSync(draft.replace('.mp4', '.sheet.jpg'))) throw new Error('the draft has no storyboard')
  if (!/ s  click /.test(stdout)) throw new Error('the draft names no beats')
  if (!/"Read me before I go" stays up \d\.\d s longer/.test(stdout) || /to read/.test(stderr)) throw new Error('a hurried caption was not held')
}

// A caption too long for a look is an error, never a caption with its end cut off. A list scrolls instead.
const longCaptions = async () => {
  const dir = join(example, 'demos/long')
  mkdirSync(dir, { recursive: true })
  const browser = await launchChromium()
  try {
    const context = await browser.newContext()
    for (const [name, look] of Object.entries(LOOKS).filter(([, look]) => look.list !== true))
      for (const format of Object.keys(STAGES)) {
        const page = lookPage(look, format)
        const layout = lookLayout(look, page, STAGES[format].width / 2, true, format)
        const cues = [{ title: 'word '.repeat(100).trim(), start: 0, end: 1 }]
        const drawn = await renderLook(context, { name, look, accent: look.accent }, layout, { dir, page, cues, end: 1, fps: 1 }).then(
          () => true,
          error => {
            if (!/doesn't fit/.test(error.message)) throw error
          }
        )
        if (drawn) throw new Error(`look ${name} (${format}): 100 words were cut off without a word`)
      }
  } finally {
    await browser.close()
  }
  console.log('long captions: refused by every look and format')
}

// The other clock, through the whole command: a few seconds of page at a time, in real time.
const slowmoOut = join(example, 'demos/slowmo')
const slowmo = async () => {
  const config = join(example, 'demos/slowmo.config.mjs')
  mkdirSync(dirname(config), { recursive: true })
  writeFileSync(config, `import base from '../demo.config.ts'\nexport default { ...base, clock: 'slowmo' }\n`)
  inShot(await run(['--preview', '--click-sound', '--config', config, '--out', slowmoOut, 'rings']))
}

// A comparison with everything a side can carry: verdicts, code cards and a headline set as a command line.
const shortlist = join(root, 'examples/shortlist')
const marked = () => {
  const config = join(shortlist, 'demos/marked.config.mjs')
  mkdirSync(dirname(config), { recursive: true })
  writeFileSync(
    config,
    `import base from '../demo.config.ts'
const scene = base.scenes.find(({ id }) => id === 'duplicates')
const before = { ...scene.before, label: 'Added twice', verdict: 'bad', code: 'form(title)' }
const after = { ...scene.after, label: 'Caught in time', verdict: 'good', code: 'form(title)\\n+ similar(title)' }
export default { ...base, scenes: [{ ...scene, id: 'marked', headlineStyle: 'prompt', before, after }] }
`
  )
  return run(['--preview', '--style', 'square', '--look', 'block', '--config', config], shortlist)
}

// The recordings, longest first and as many at a time as the machine has pairs of cores: each keeps about two busy.
const jobs = [
  () => run(['--preview', 'rings', 'board', 'palette', '--manifest', manifest]).then(inShot),
  // The realistic example: signs in and resets its data in setup. Its scenes check what the app did.
  () => run(['--preview'], shortlist).then(inShot),
  () => run(['--preview', '--style', 'square', '--look', 'steps', 'rings']),
  marked,
  () => run(['--preview', '--style', 'vertical', '--gif', 'rings']),
  // At full quality, where the page's pixel ratio is 2: the scene checks it stays 2, across two pages.
  () => run(['--out', join(example, 'demos/final'), 'pages']),
  () => checkCursorInShot(['frames']),
  checkPageStyles,
  () => checkSounds('frames'),
  checkStartTimes,
  checkPageTime,
  checkVideos,
  ...['steady', 'follow', 'vertical', 'draft'].map(name => () => checkCameraInStep([name])),
  drafts,
  longCaptions,
  () => run(['--preview', '--style', 'spec', 'rings']),
  () => run(['--preview', '--look', 'poster', '--accent', '#2453d6', '--cursor', 'touch', '--click', 'ink', '--out', posterOut, 'rings']),
  () => run(['--preview', '--frame', 'browser', '--click-sound', '--out', browserOut, 'rings']),
]
// By themselves: they run in real time.
await checkCursorInShot(['slowmo'])
await checkCameraInStep(['slowmo'])
await slowmo()
await checkSounds('slowmo')
const lanes = Math.max(1, Math.floor(availableParallelism() / 2))
await Promise.all(
  Array.from({ length: lanes }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job()
  })
)
if (Math.abs(probe(draft).seconds - probe(join(out, 'rings.mp4')).seconds) > 0.2) throw new Error('the draft is not as long as the preview')

// Pull request mode: pretend the head branch changed `board` (its video swapped for `rings`), recoloured a button in
// `button` (`rings` again, with a small box drawn on it for a second), broke `palette` and added nothing. `evertake pr`
// must lay `board` side by side, report `button` and `palette` and pass `rings`.
const base = JSON.parse(readFileSync(manifest, 'utf8'))
const head = structuredClone(base)
const rings = head.scenes.find(scene => scene.id === 'rings')
Object.assign(head.scenes.find(scene => scene.id === 'board'), { file: rings.file, seconds: rings.seconds })
Object.assign(head.scenes.find(scene => scene.id === 'palette'), {
  status: 'failed',
  error: 'locator.click: Timeout 5000ms exceeded',
  file: undefined,
})
const recoloured = join(example, 'demos/rings.recoloured.mp4')
const box = "drawbox=x=440:y=250:w=64:h=24:color=#2453d6:t=fill:enable='between(t,3,4)'"
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', rings.file, '-vf', box, '-pix_fmt', 'yuv420p', recoloured])
base.scenes.push({ ...rings, id: 'button' })
head.scenes.push({ ...rings, id: 'button', file: recoloured })
const baseManifest = join(example, 'demos/manifest.base.json')
writeFileSync(baseManifest, JSON.stringify(base))
const headManifest = join(example, 'demos/manifest.head.json')
writeFileSync(headManifest, JSON.stringify(head))
const prOut = join(example, 'demos/pr')
await run(['pr', '--head', headManifest, '--base', baseManifest, '--out', prOut, '--media-url', 'https://example.test/pr'])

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

/** The comparisons are in the other example. */
const compared = '../../../shortlist/demos/preview'
const expected = [
  { file: 'rings.mp4', width: 960, height: 540, min: 8, max: 30, srt: true },
  { file: '../slowmo/rings.mp4', width: 960, height: 540, min: 8, max: 30, srt: true },
  { file: 'rings.spec.mp4', width: 960, height: 960, min: 8, max: 30, srt: true },
  { file: 'rings.square.mp4', width: 960, height: 960, min: 8, max: 30, srt: true },
  { file: 'rings.vertical.mp4', width: 540, height: 960, min: 8, max: 30, srt: true, gif: true },
  { file: 'board.mp4', width: 960, min: 6, max: 20, srt: true },
  { file: 'palette.mp4', width: 960, min: 4, max: 20, srt: true },
  { file: `${compared}/duplicates.mp4`, width: 960, min: 4, max: 30, srt: false },
  { file: `${compared}/marked.square.mp4`, width: 960, height: 960, min: 4, max: 30, srt: false },
  { file: `${compared}/askers.mp4`, width: 960, min: 6, max: 40, srt: true },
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
for (const [id, want] of [['rings', 'unchanged'], ['board', 'changed'], ['button', 'changed'], ['palette', 'broken']])
  if (statusOf(id) !== want) failures.push(`pr: ${id} is ${statusOf(id)}, want ${want}`)
const compare = join(prOut, 'board.compare.mp4')
if (!existsSync(compare)) failures.push('pr: no board.compare.mp4')
else {
  const got = probe(compare)
  if (got.width !== 1280 || got.codec !== 'h264') failures.push(`pr: board.compare.mp4 ${got.width} px ${got.codec}`)
  console.log(`pr board.compare.mp4: ${got.width}×${got.height}, ${got.seconds.toFixed(1)} s`)
}
for (const file of ['board.compare.gif', 'board.compare.jpg', 'comment.md'])
  if (!existsSync(join(prOut, file))) failures.push(`pr: no ${file}`)

if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log('✓ e2e: every example video renders and moves; frames draw; clicks and page actions sound; pr mode compares, reports and passes')
