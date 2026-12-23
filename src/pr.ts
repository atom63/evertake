/**
 * Pull request mode: given the manifests of one recording run on a pull request's base and one on its head, works
 * out which scenes changed, lays each changed scene's two videos side by side, makes GIF previews and writes the
 * comment the GitHub Action posts. The pure parts (`classify`, `prComment`) are tested in scripts/self-check.ts.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Browser } from 'playwright'
import { composeComparison } from './compare.ts'
import { ffmpeg, probe } from './ffmpeg.ts'

/** What one recording run wrote, from `evertake --manifest <file>`. */
export interface Manifest {
  version: 1
  style: string
  preview: boolean
  scenes: ManifestScene[]
}

export interface ManifestScene {
  id: string
  title: string
  kind: 'scene' | 'comparison'
  status: 'ok' | 'failed' | 'skipped'
  /** The MP4, absolute. */
  file?: string
  /** Video length in seconds. */
  seconds?: number
  error?: string
  /** For a failed scene, the page when it failed. */
  screenshot?: string
}

export type PrStatus = 'changed' | 'unchanged' | 'new' | 'removed' | 'broken' | 'skipped'

/** One scene's row in the comment. Media paths are relative to the output folder. */
export interface PrRow {
  id: string
  title: string
  status: PrStatus
  /** The side-by-side video for a changed scene, the head video for a new one. */
  video?: string
  gif?: string
  /** A still: the comparison's cover, or the failed page. */
  image?: string
  error?: string
  /** Why the comparison video is missing, when making it failed. */
  note?: string
  seconds?: number
  baseSeconds?: number
}

/**
 * The most any small block of the picture may differ from its base, in levels of 255, for a scene to count as
 * unchanged. Two recordings of the same code reach 11 through compression alone; a recoloured button starts near 90.
 */
export const SAME_DIFFERENCE = 20
/** And within this many seconds of its length. */
export const SAME_SECONDS = 0.3

/** How a scene fares between base and head. `same` is whether its two videos look alike (both recorded). */
export function classify(
  base: ManifestScene | undefined,
  head: ManifestScene | undefined,
  same?: boolean
): PrStatus {
  if (head?.status === 'failed') return 'broken'
  if (!head || head.status === 'skipped') return base?.status === 'ok' ? 'removed' : 'skipped'
  if (!base || base.status !== 'ok') return 'new'
  return same ? 'unchanged' : 'changed'
}

/** The marker that lets the Action update its own comment instead of adding another. */
export const COMMENT_MARKER = '<!-- evertake -->'

/**
 * A file's address under `mediaUrl`: `{file}` in it is replaced with the file name, or else the file is appended
 * after a slash. `https://github.com/o/r/blob/evertake-media/pr-7/{file}?raw=true` serves images from a private repo
 * to anyone who can read it.
 */
export function mediaLink(mediaUrl: string, file: string): string {
  return mediaUrl.includes('{file}')
    ? mediaUrl.replace('{file}', encodeURIComponent(file))
    : `${mediaUrl.replace(/\/$/, '')}/${encodeURIComponent(file)}`
}

const ICON: Record<PrStatus, string> = {
  broken: '❌',
  changed: '🎬',
  new: '✨',
  removed: '🗑️',
  unchanged: '✓',
  skipped: '–',
}

const ORDER: PrStatus[] = ['broken', 'changed', 'new', 'removed', 'unchanged', 'skipped']

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The pull request comment. `mediaUrl` is where the output folder's files are served from (a raw URL on a media
 * branch); without it the comment names the files and points to the run's artifact.
 */
export function prComment(
  rows: PrRow[],
  options: { mediaUrl?: string; runUrl?: string; sha?: string; baseNote?: string } = {}
): string {
  const url = (file: string) => (options.mediaUrl ? mediaLink(options.mediaUrl, file) : undefined)
  const count = (status: PrStatus) => rows.filter(row => row.status === status).length
  const broken = count('broken')
  const moved = count('changed') + count('new') + count('removed')
  const lines = [COMMENT_MARKER]
  const at = options.sha ? ` at \`${options.sha.slice(0, 7)}\`` : ''
  if (broken)
    lines.push(
      `### ❌ evertake: ${plural(broken, 'demo')} broke${at}`,
      '',
      'A scene no longer runs against this branch: a selector moved, or the flow changed. Fix the scene or the UI.'
    )
  else if (moved) lines.push(`### 🎬 evertake: ${plural(moved, 'demo')} changed${at}`)
  else lines.push(`### ✓ evertake: every demo looks the same${at}`)
  if (options.baseNote)
    lines.push('', `> **Note:** ${options.baseNote}, so there is nothing to compare against.`)

  for (const status of ORDER) {
    if (status === 'unchanged' || status === 'skipped') continue
    for (const row of rows.filter(r => r.status === status)) {
      lines.push('', `#### ${ICON[status]} ${row.title} (\`${row.id}\`)`)
      if (status === 'broken') {
        if (row.error) lines.push('', '```', row.error.trim().split('\n').slice(0, 6).join('\n'), '```')
        const image = row.image && url(row.image)
        if (image) lines.push('', `<img src="${image}" width="480" alt="${row.id} when it failed">`)
        continue
      }
      if (status === 'removed') {
        lines.push('', 'Recorded on the base branch, not on this one.')
        continue
      }
      const lengths = row.seconds === undefined ? [] : [row.baseSeconds, row.seconds].filter(s => s !== undefined)
      const seconds = lengths.map(length => `${length.toFixed(1)} s`).join(' → ')
      const gif = row.gif && url(row.gif)
      const video = row.video && url(row.video)
      if (gif) {
        const alt = status === 'changed' ? `${row.id}, before and after` : row.id
        lines.push('', video ? `[![${alt}](${gif})](${video})` : `![${alt}](${gif})`)
      }
      const links = [video && `[MP4](${video})`, seconds].filter(Boolean)
      if (!gif && row.video) links.unshift(`\`${row.video}\``)
      if (links.length) lines.push('', links.join(' · '))
      if (row.note) lines.push('', `> ${row.note}`)
    }
  }

  const same = rows.filter(row => row.status === 'unchanged')
  if (same.length)
    lines.push(
      '',
      `<details><summary>${plural(same.length, 'scene')} unchanged</summary>`,
      '',
      same.map(row => `- ${row.title} (\`${row.id}\`)`).join('\n'),
      '',
      '</details>'
    )
  const footer = [
    options.runUrl && `[Run](${options.runUrl})`,
    !options.mediaUrl && 'videos are in the run’s artifact',
    'recorded by [evertake](https://github.com/atom63/evertake)',
  ].filter(Boolean)
  lines.push('', `<sub>${footer.join(' · ')}</sub>`, '')
  return lines.join('\n')
}

// ---------- the side effects: ffmpeg and the browser ----------

/**
 * How far apart two videos are where they differ most: the largest mean difference of any 16 px block, in levels of
 * 255, at 6 fps and 960 px wide, over the shorter one. A mean over the whole picture hides a change as small as a button.
 */
export function largestDifference(a: string, b: string): number {
  const sample = 'fps=6,scale=960:-2:flags=area,format=yuv444p'
  const blocks = 'scale=iw/16:ih/16:flags=area,signalstats,metadata=print:file=-'
  const graph = `[0:v]${sample}[a];[1:v]${sample}[b];[a][b]blend=all_mode=difference:shortest=1,${blocks}`
  const args = ['-v', 'error', '-i', a, '-i', b, '-lavfi', graph, '-f', 'null', '-']
  const run = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const peaks = [...(run.stdout ?? '').matchAll(/signalstats\.[YUV]MAX=([\d.]+)/g)].map(match => Number(match[1]))
  if (run.status !== 0 || !peaks.length) throw new Error(`ffmpeg could not compare the videos: ${run.stderr?.slice(-400)}`)
  return peaks.reduce((most, peak) => Math.max(most, peak), 0)
}

/** A GIF preview for the comment: 12 fps, `width` px, one palette for the whole clip. */
export function makeGif(video: string, gif: string, width = 720) {
  const palette = 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4'
  ffmpeg('-i', video, '-vf', `fps=12,scale=${width}:-2:flags=lanczos,${palette}`, gif)
}

function readManifest(file: string): Manifest | undefined {
  if (!existsSync(file)) return undefined
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as Manifest
  if (manifest.version !== 1) throw new Error(`${file}: unknown manifest version ${manifest.version}`)
  return manifest
}

export interface PrOptions {
  /** The head run's manifest. */
  head: string
  /** The base run's manifest; missing when the base branch has no demos yet. */
  base?: string
  out: string
  mediaUrl?: string
  runUrl?: string
  sha?: string
  /** Why the base run is missing (it failed), for the comment. */
  baseNote?: string
  /** Width of the side-by-side videos. Default 1280. */
  width?: number
  gifWidth?: number
}

/** Writes `out/comment.md`, `out/summary.json` and the videos and GIFs they link to. Returns the rows. */
export async function runPr(browser: Browser, options: PrOptions): Promise<PrRow[]> {
  const head = readManifest(options.head)
  if (!head) throw new Error(`no manifest at ${options.head}`)
  const base = options.base ? readManifest(options.base) : undefined
  const out = resolve(options.out)
  mkdirSync(out, { recursive: true })
  const ids = [...new Set([...head.scenes, ...(base?.scenes ?? [])].map(scene => scene.id))]
  const rows: PrRow[] = []
  for (const id of ids) {
    const h = head.scenes.find(scene => scene.id === id)
    const b = base?.scenes.find(scene => scene.id === id)
    const title = h?.title ?? b?.title ?? id
    let same: boolean | undefined
    if (h?.status === 'ok' && b?.status === 'ok' && h.file && b.file) {
      const lengths = Math.abs((h.seconds ?? 0) - (b.seconds ?? 0))
      try {
        same = lengths <= SAME_SECONDS && largestDifference(b.file, h.file) <= SAME_DIFFERENCE
      } catch {
        same = false // a pair ffmpeg cannot compare is shown as changed, side by side
      }
    }
    const status = classify(b, h, same)
    const row: PrRow = { id, title, status, seconds: h?.seconds, baseSeconds: b?.seconds }
    // One scene's media failing must not cost the whole comment.
    try {
      if (status === 'broken') {
        row.error = h?.error
        if (h?.screenshot && existsSync(h.screenshot)) {
          row.image = `${id}.failed.png`
          copyFileSync(h.screenshot, join(out, row.image))
        }
      } else if (status === 'new' && h?.file) {
        row.video = `${id}.mp4`
        copyFileSync(h.file, join(out, row.video))
        row.gif = `${id}.gif`
        makeGif(h.file, join(out, row.gif), options.gifWidth)
      } else if (status === 'changed' && h?.file && b?.file) {
        const size = probe(h.file)
        row.video = `${id}.compare.mp4`
        const file = join(out, row.video)
        await composeComparison(
          browser,
          {
            id,
            headline: title,
            mode: 'together',
            before: { label: 'Before (base)' },
            after: { label: 'After (this PR)' },
          },
          [
            { file: b.file, length: probe(b.file).seconds },
            { file: h.file, length: size.seconds },
          ],
          size.width / size.height,
          file,
          {
            workDir: join(out, '.work', id),
            encode: { width: options.width ?? 1280, preset: 'veryfast', crf: 23 },
          }
        )
        row.image = `${id}.compare.jpg`
        row.gif = `${id}.compare.gif`
        makeGif(file, join(out, row.gif), options.gifWidth)
      }
    } catch (error) {
      row.video = row.gif = row.image = undefined
      row.note = `Could not make this scene's video: ${String(error).split('\n')[0]}`
      console.warn(String(error)) // the comment has the first line; the log, all of it
    }
    rows.push(row)
    console.log(`${ICON[status]} ${id}: ${status}${row.video ? ` -> ${row.video}` : ''}`)
  }
  writeFileSync(
    join(out, 'comment.md'),
    prComment(rows, options)
  )
  writeFileSync(join(out, 'summary.json'), `${JSON.stringify({ rows }, null, 2)}\n`)
  return rows
}
