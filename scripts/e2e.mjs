// End-to-end check: records the example for real (Chromium + ffmpeg) and checks every video it writes.
// Run after `pnpm build`. CI runs it on every push; locally it needs Playwright's Chromium (or CHROMIUM_PATH).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const example = join(root, 'examples/basic')
const bin = join(root, 'bin/evertake.mjs')
const out = join(example, 'demos/preview')

const run = args => execFileSync(process.execPath, [bin, ...args], { cwd: example, stdio: 'inherit' })
run(['--preview', 'rings', 'divider', 'details'])
run(['--preview', '--style', 'spec', 'rings'])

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
    '-frames:v', '1', '-lavfi', 'ssim', '-f', 'null', '-',
  ])
  const match = /All:([\d.]+)/.exec(result)
  if (!match) throw new Error(`no SSIM for ${file}`)
  return Number(match[1])
}

/** Runs a command and returns its stderr, where ffmpeg writes filter summaries. */
function spawn(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr}`)
  return result.stderr
}

const expected = [
  { file: 'rings.mp4', width: 960, min: 8, max: 30, srt: true },
  { file: 'rings.spec.mp4', width: 960, min: 8, max: 30, srt: true },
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

if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log('✓ e2e: every example video renders and moves')
