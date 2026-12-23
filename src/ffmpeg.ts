import { execFileSync } from 'node:child_process'

/**
 * The ffmpeg option that reads a filtergraph from a file. FFmpeg 7 reads any option's value from a file as
 * `-/<option> <file>`; later builds no longer have `-filter_complex_script`, which builds before 7 still need.
 * `help` is the output of `ffmpeg -h full`.
 */
export function filterFileOption(help: string): string {
  return help.includes('-filter_complex_script') ? '-filter_complex_script' : '-/filter_complex'
}

/** The ffmpeg input of a picture that stays up: see `held`. */
export const stillInput = (file: string, fps: number) => ['-framerate', String(fps), '-i', file]

/**
 * A filter chain that holds input `input`'s one picture for `seconds`. `prepare` (a scale, a crop, a pixel format) runs
 * once, on the picture, not on every frame; so does its decoding, which `-loop 1` repeats for each frame: for two
 * 1920 px PNGs that took longer than encoding the video.
 */
export const held = (input: number, seconds: number, fps: number, prepare: string) =>
  `[${input}:v]${prepare},loop=loop=${Math.ceil(seconds * fps)}:size=1,setpts=N/(${fps}*TB)`

let installed: string | undefined

/** `filterFileOption` for the ffmpeg on PATH, asked once per process. */
export function installedFilterFileOption(): string {
  installed ??= filterFileOption(
    execFileSync('ffmpeg', ['-hide_banner', '-h', 'full'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  )
  return installed
}
