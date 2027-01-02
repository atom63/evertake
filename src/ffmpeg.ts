import { execFile, execFileSync } from 'node:child_process'
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

/** Runs ffmpeg quietly, over any file that is there. */
export const ffmpeg = (...args: string[]) =>
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })

/** The same with a filtergraph from `file`, without waiting for it here, so several can run side by side. */
export const ffmpegFilter = (file: string, inputs: string[], output: string[]) =>
  promisify(execFile)('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, installedFilterFileOption(), file, ...output])

export function hasFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** A video's size, its length in seconds and its frames a second. */
export function probe(file: string) {
  const entries = 'stream=width,height,r_frame_rate:format=duration'
  const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', entries, '-of', 'json', file]
  const { streams, format } = JSON.parse(execFileSync('ffprobe', args, { encoding: 'utf8' })) as {
    streams: { width: number; height: number; r_frame_rate: string }[]
    format: { duration: string }
  }
  const [{ width, height, r_frame_rate }] = streams
  const [frames, per] = r_frame_rate.split('/').map(Number)
  return { width, height, seconds: Number(format.duration), fps: frames / per }
}

/** Whether a video has a sound track. */
export const hasSound = (file: string) =>
  execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
  }).trim() !== ''

/** Copies a video to `outFile` with a silent sound track, like the one evertake gives a video. */
export const addSilence = (file: string, outFile: string) =>
  ffmpeg(
    ...['-i', file, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', probe(file).seconds.toFixed(3)],
    ...['-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', outFile]
  )

/**
 * The ffmpeg option that reads a filtergraph from a file. FFmpeg 7 reads any option's value from a file as
 * `-/<option> <file>`; later builds no longer have `-filter_complex_script`, which builds before 7 still need.
 * `help` is the output of `ffmpeg -h full`.
 */
export function filterFileOption(help: string): string {
  return help.includes('-filter_complex_script') ? '-filter_complex_script' : '-/filter_complex'
}

let installed: string | undefined

/** `filterFileOption` for the ffmpeg on PATH, asked once per process. */
function installedFilterFileOption(): string {
  installed ??= filterFileOption(
    execFileSync('ffmpeg', ['-hide_banner', '-h', 'full'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  )
  return installed
}

/**
 * Pictures as one video, by ffmpeg's concat demuxer: each file for so many seconds, the last one held. A still
 * image's timestamps are on its demuxer's clock, 1/25 s unless told otherwise: that rounded every frame to 40 ms steps
 * and the fps filter then dropped most of them. 1/6000 s holds a 60 fps grid exactly.
 */
export function writePictureList(list: string, pictures: { file: string; seconds: number }[]) {
  const entry = (file: string) => `file '${file}'\noption framerate 6000`
  const lines = pictures.map(({ file, seconds }) => `${entry(file)}\nduration ${seconds.toFixed(6)}`)
  writeFileSync(list, [...lines, entry(pictures[pictures.length - 1].file)].join('\n'))
}

/** Repeats a chain's one frame for `seconds`. */
export const repeat = (seconds: number, fps: number) =>
  `loop=loop=${Math.ceil(seconds * fps)}:size=1,setpts=N/(${fps}*TB)`

/**
 * A filter chain that holds input `input`'s one picture for `seconds`. `prepare` (a scale, a crop, a pixel format) runs
 * once, on the picture, not on every frame; so does its decoding, which `-loop 1` repeats for each frame: for two
 * 1920 px PNGs that took longer than encoding the video.
 */
export const held = (input: number, seconds: number, fps: number, prepare: string) =>
  `[${input}:v]${prepare},${repeat(seconds, fps)}`

/** A filtergraph being put together, with its inputs. `end` is the video's length in seconds. */
export class Graph {
  readonly inputs: string[] = []
  readonly chains: string[] = []
  readonly fps: number
  readonly end: number
  /** How many inputs there are: the number of the next one. */
  count = 0

  constructor(fps: number, end: number) {
    this.fps = fps
    this.end = end
  }

  /** Adds an input, by the arguments that name it, and returns its number. */
  input(...args: string[]) {
    this.inputs.push(...args)
    return this.count++
  }

  /** The start of a chain: a picture that stays up (`held`). */
  still(file: string, prepare: string, seconds = this.end) {
    const input = this.input('-framerate', String(this.fps), '-i', file)
    return held(input, seconds, this.fps, prepare)
  }

  /** A list from `writePictureList`. */
  pictures(list: string) {
    return this.input('-f', 'concat', '-safe', '0', '-i', list)
  }

  add(...chains: string[]) {
    this.chains.push(...chains)
  }

  /** Encodes the picture at `label` to H.264, with `audio` a track's input and output arguments. */
  encode(
    label: string,
    outFile: string,
    dir: string,
    options: { preset: string; crf: number; audio: { inputs: string[]; output: string[] } }
  ) {
    const { preset, crf, audio } = options
    const filter = join(dir, 'filter.txt')
    writeFileSync(filter, this.chains.join(';\n'))
    // Whole or not there at all, also when two runs make the same video at once.
    const part = outFile.replace(/(\.\w+)?$/, `.part-${process.pid}$1`)
    try {
      ffmpeg(
        // Frames come in more than one size: keep the filters running across the changes.
        ...['-reinit_filter', '0', ...this.inputs, ...audio.inputs],
        ...[installedFilterFileOption(), filter, '-map', label, ...audio.output],
        ...['-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-tune', 'animation'],
        // A picture list repeats its last picture; ffmpeg 9 holds that repeat for its full duration too.
        ...['-movflags', '+faststart', '-t', this.end.toFixed(3), part]
      )
      renameSync(part, outFile)
    } finally {
      rmSync(part, { force: true })
    }
  }
}

export const coverOf = (video: string) => video.replace(/\.mp4$/, '.jpg')

/** Writes a video's JPEG cover: its frame at `seek` (`-ss <seconds>` or `-sseof -<seconds>`). */
export const writeCover = (video: string, ...seek: [string, string]) =>
  ffmpeg(...seek, '-i', video, '-frames:v', '1', '-q:v', '2', coverOf(video))
