import { execFileSync } from 'node:child_process'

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
export function installedFilterFileOption(): string {
  installed ??= filterFileOption(
    execFileSync('ffmpeg', ['-hide_banner', '-h', 'full'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  )
  return installed
}
