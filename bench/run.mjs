/**
 * Films one self-playing page with evertake and with Playwright's own recorders, and reads from each video which moments
 * of the page it holds. A black-box test: only the finished file is looked at.
 *
 *   pnpm build && node bench/run.mjs --label my-laptop            # 2 takes each, about 5 minutes
 *   node bench/run.mjs --label 2-cores --only evertake,webm-60    # some of the recorders
 *   node bench/run.mjs --tools ../recorders                       # also the other tools installed in that folder:
 *                                                                # npm i clipwise @mcpware/pagecast playcast playwright@1.66.0
 *
 * Takes run one after another, because a busy machine changes the result. Writes bench/results/<label>.json; the videos
 * stay in --out (default: a temp folder). Needs ffmpeg.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { cpus, platform, tmpdir, arch, totalmem, availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'

const { values: flags } = parseArgs({
  options: {
    label: { type: 'string', default: `${platform()}-${arch()}` },
    only: { type: 'string' },
    takes: { type: 'string', default: '2' },
    tools: { type: 'string' },
    out: { type: 'string', default: join(tmpdir(), 'evertake-bench') },
  },
})
const here = fileURLToPath(new URL('.', import.meta.url))
const page = new URL('page.html', import.meta.url).href
const executablePath = process.env.CHROMIUM_PATH
const size = { width: 1920, height: 1080 }
const BITS = 12
// The stretch that is measured: page frames 60 to 540, eight seconds, clear of both ends.
const [FROM, TO] = [60, 540]
const STILLS = [120, 210, 300, 390, 480]
const sleep = ms => new Promise(done => setTimeout(done, ms))

/** Films the page in real time: `film` gets it ready to record, and may return what ends the recording. */
async function realTime(file, contextOptions, film) {
  const browser = await chromium.launch({ executablePath })
  const context = await browser.newContext({ viewport: size, ...contextOptions })
  const tab = await context.newPage()
  await tab.goto(page)
  const stop = await film?.(tab)
  await sleep(500)
  await tab.evaluate(() => window.start())
  await sleep(11_000)
  await stop?.()
  const video = tab.video()
  await context.close()
  if (video) renameSync(await video.path(), file)
  await browser.close()
}
const screencast = options => (file, dir) =>
  realTime(file, {}, async tab => {
    await tab.screencast.start({ path: file, size, ...options })
    return () => tab.screencast.stop()
  })

const RECORDERS = {
  evertake: {
    what: 'evertake, final quality', file: 'motion.mp4',
    record: async (_file, dir) =>
      void execFileSync(process.execPath, [join(here, '../bin/evertake.mjs'), '--config', join(here, 'demo.config.ts'), '--out', dir], { cwd: here, stdio: 'pipe' }),
  },
  'record-video': {
    what: 'Playwright recordVideo', file: 'motion.webm',
    record: (file, dir) => realTime(file, { recordVideo: { dir, size } }),
  },
  'webm-25': { what: 'Playwright screencast, defaults', file: 'motion.webm', record: screencast({}) },
  'webm-60': { what: 'Playwright screencast, fps 60, quality 100', file: 'motion.webm', record: screencast({ fps: 60, quality: 100 }) },
  'mp4-60': { what: 'Playwright screencast, MP4, fps 60', file: 'motion.mp4', record: screencast({ fps: 60 }) },
}

// Other tools, each at the best quality it offers, with its zoom, cursor and background off where it has them.
const tool = path => join(resolve(flags.tools), 'node_modules', path)
const load = path => import(pathToFileURL(tool(path)).href)
const playing = `${page}?play=1000`
const node = (args, cwd) => execFileSync(process.execPath, args, { cwd, stdio: 'pipe' })
if (flags.tools)
  Object.assign(RECORDERS, {
    clipwise: {
      what: 'clipwise, fps 30, preset archive', file: 'motion.mp4',
      record: async (_file, dir) => {
        const off = { enabled: false }
        const scenario = {
          name: 'motion', viewport: size,
          effects: { zoom: off, cursor: off, background: { type: 'solid', value: '#ffffff', padding: 0, borderRadius: 0, shadow: false } },
          output: { format: 'mp4', ...size, fps: 30, preset: 'archive', outputDir: dir, filename: 'motion' },
          // Its video starts after the first step. At fps 60 the frames it could not catch are left out, not held, so the
          // video runs fast; 30 is its default and plays at the right speed.
          steps: [
            { actions: [{ action: 'navigate', url: playing, waitUntil: 'load' }], captureDelay: 0, holdDuration: 0 },
            { actions: [{ action: 'wait', duration: 12_500 }], captureDelay: 0, holdDuration: 0 },
          ],
        }
        writeFileSync(join(dir, 'motion.yaml'), JSON.stringify(scenario)) // JSON is YAML
        node([tool('clipwise/dist/cli/index.js'), 'record', join(dir, 'motion.yaml'), '-f', 'mp4', '-o', dir], dir)
      },
    },
    pagecast: {
      what: 'pagecast', file: 'motion.mp4',
      record: async (file, dir) => {
        const { setHeadless, startRecording, stopRecording, cleanup } = await load('@mcpware/pagecast/src/recorder.js')
        const { convertToMp4 } = await load('@mcpware/pagecast/src/converter.js')
        setHeadless(true)
        const { sessionId } = await startRecording(playing, { ...size, outputDir: dir })
        await sleep(12_500)
        const { webmPath } = await stopRecording(sessionId)
        await convertToMp4(webmPath, { outputPath: file })
        await cleanup()
      },
    },
    playcast: {
      what: 'playcast', file: 'motion.webm',
      record: async file => {
        const { create } = await load('playcast/dist/index.js')
        await realTime(file, {}, async tab => {
          const cast = create(tab, { showActions: false })
          await cast.start(file)
          return () => cast.stop()
        })
      },
    },
  })

const ff = args => execFileSync('ffmpeg', ['-v', 'error', ...args], { maxBuffer: 1 << 30 })

/** The page frame shown at every 1/60 s of the video, read from the strip; -1 where there is none. */
function framesOf(file) {
  const cells = BITS + 4
  // The middle of each cell, away from the blur of the encoder at its edges.
  const raw = ff(['-i', file, '-vf', `fps=60,scale=1920:1080,crop=${cells * 60}:20:0:1050,scale=${cells * 6}:1:flags=area,format=gray`, '-f', 'rawvideo', '-'])
  const width = cells * 6
  return Array.from({ length: raw.length / width }, (_, at) => {
    const bit = i => (raw[at * width + i * 6 + 2] + raw[at * width + i * 6 + 3] > 255 ? 1 : 0)
    if (bit(0) || !bit(1) || !bit(cells - 2) || bit(cells - 1)) return -1
    let frame = 0
    for (let i = 0; i < BITS; i += 1) frame = frame * 2 + bit(i + 2)
    return frame
  })
}

function motionOf(shown) {
  const window = shown.slice(shown.findIndex(f => f >= FROM), shown.findLastIndex(f => f >= FROM && f <= TO) + 1)
  const seconds = window.length / 60
  let held = 0
  let longest = 0
  window.forEach((f, i) => {
    held = i && f === window[i - 1] ? held + 1 : 1
    longest = Math.max(longest, held)
  })
  const distinct = new Set(window.filter(f => f >= 0)).size
  return {
    window,
    fps: +(distinct / seconds).toFixed(1),
    missing: +(100 * (1 - distinct / (TO - FROM + 1))).toFixed(1),
    longestHoldMs: Math.round((longest * 1000) / 60),
    seconds: +seconds.toFixed(2),
  }
}

/** How much of two takes shows the same moment at the same time, at the offset that suits them best. */
function same(a, b) {
  const at = shift => {
    let equal = 0
    let of = 0
    for (let i = 0; i < a.length; i += 1)
      if (b[i + shift] !== undefined) {
        of += 1
        equal += a[i] === b[i + shift] ? 1 : 0
      }
    return equal / of
  }
  return +(100 * Math.max(...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map(at))).toFixed(1)
}

/** SSIM of moving frames against the browser's own picture of the same moment. */
async function sharpness(file, shown, dir, stills) {
  const scores = []
  for (const want of STILLS) {
    // The moment nearest to the wanted one that this video holds.
    const got = shown.reduce((best, f) => (f >= 0 && Math.abs(f - want) < Math.abs(best - want) ? f : best), Infinity)
    const at = shown.indexOf(got)
    const reference = join(dir, `ref-${got}.png`)
    await stills.goto(`${page}?at=${got}`)
    await stills.screenshot({ path: reference })
    // The page alone: not the strip, nor the corner where evertake's cursor rests.
    const crop = 'crop=1840:1000:0:30,format=gray'
    const log = execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "$1" -i "$2" -lavfi "[0:v]fps=60,trim=start_frame=${at}:end_frame=${at + 1},scale=1920:1080,${crop}[a];[1:v]${crop}[b];[a][b]ssim" -f null - 2>&1`, 'sh', file, reference]).toString()
    scores.push(Number(/All:([\d.]+)/.exec(log)[1]))
  }
  return +(scores.reduce((a, b) => a + b) / scores.length).toFixed(4)
}

const names = flags.only ? flags.only.split(',') : Object.keys(RECORDERS)
const results = []
const browser = await chromium.launch({ executablePath })
for (const name of names) {
  const { what, file: base, record } = RECORDERS[name]
  const takes = []
  for (let take = 1; take <= Number(flags.takes); take += 1) {
    const dir = join(flags.out, flags.label, `${name}-${take}`)
    mkdirSync(dir, { recursive: true })
    const file = join(dir, base)
    const began = performance.now()
    try {
      await record(file, dir)
    } catch (error) {
      console.error(`${name}: ${String(error.stderr ?? error.message).trim().split('\n')[0]}`)
      break
    }
    const wall = +((performance.now() - began) / 1000).toFixed(1)
    takes.push({ file, dir, wall, shown: framesOf(file) })
  }
  if (!takes.length) continue
  const measured = takes.map(take => motionOf(take.shown))
  const stills = await browser.newPage({ viewport: size })
  const row = {
    name, what,
    takes: measured.map(({ window, ...rest }, i) => ({ ...rest, wallSeconds: takes[i].wall })),
    sameMomentPercent: measured.length > 1 ? same(measured[0].window, measured[1].window) : null,
    ssim: await sharpness(takes[0].file, takes[0].shown, takes[0].dir, stills),
    megabytes: +(readFileSync(takes[0].file).length / 1e6).toFixed(1),
  }
  await stills.close()
  results.push(row)
  console.log(JSON.stringify(row))
}
const machine = {
  cpu: cpus()[0].model, cores: availableParallelism(), memoryGB: Math.round(totalmem() / 2 ** 30), os: `${platform()} ${arch()}`,
  node: process.version, chromium: browser.version(), ffmpeg: ff(['-version']).toString().split(' ')[2], date: new Date().toISOString().slice(0, 10),
}
await browser.close()
mkdirSync(join(here, 'results'), { recursive: true })
writeFileSync(join(here, 'results', `${flags.label}.json`), `${JSON.stringify({ machine, results }, null, 2)}\n`)
