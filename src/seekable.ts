/**
 * A quick copy of each video a page loads. The stepped clock moves a video on by seeking, once a frame, and a seek
 * decodes everything since the last key frame: a video encoded for the web has one every few seconds, so a frame five
 * seconds in took 0.3 s. The page gets a copy in which every picture is a key frame, encoded without loss, so it shows
 * the same pixels.
 *
 * Only without a GPU (`--disable-gpu`): the GPU may decode the original, and not the copy, and on a Mac one of them then
 * comes out darker.
 *
 * Whatever can't be copied like that stays as it is: a long video, a live stream, one with transparency or more than
 * 8 bits a colour, one whose size or frame rate varies, and any when the browser doesn't play lossless H.264 (Playwright's own Chromium before 1.57).
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { open, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Page } from 'playwright'

const run = promisify(execFile)

/** Larger files and longer videos (in pixels, over all frames: a minute at 720p) take more time and disk than they save. */
const MOST_BYTES = 64 * 2 ** 20
const MOST_PIXELS = 2e9
/** With a key frame at least this often a seek is quick already. */
const OFTEN = 4
/** Written into the finished video: named to the encoder, ffmpeg 8 keeps them out or converts the picture to them. */
const BT601 = ['-bsf:v', 'h264_metadata=matrix_coefficients=6:colour_primaries=6:transfer_characteristics=6']
/** How long a frame waits for a file to come, in real milliseconds, before the page's own wait begins. */
const BODY_MS = 1000
/** The most one answer carries. The browser asks for the rest. */
const PART = 4 * 2 ** 20

interface Copy {
  file: string
  type: string
  size: number
}

export interface Probed {
  streams: Record<string, unknown>[]
  packets: { flags: string; pts_time?: string }[]
  format: Record<string, string>
}

/** The first number of a `bytes=` range, and its last if it has one. */
export function rangeOf(header: string | undefined): [number, number | undefined] | undefined {
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(header ?? '') ?? []
  return from === undefined ? undefined : [Number(from), to ? Number(to) : undefined]
}

/**
 * The colours to name in a copy of this video, as ffmpeg options, or undefined when a copy would look different or isn't
 * worth its time. `probed` is what ffprobe says of it.
 */
export function copyColors({ streams, packets }: Probed): string[] | undefined {
  const videos = streams.filter(stream => stream.codec_type === 'video')
  const [video] = videos
  if (videos.length !== 1 || !/^yuvj?420p$/.test(String(video.pix_fmt))) return
  // ffprobe names no pixel format for the transparency of a WebM. A turned video would be turned twice, or not at all.
  if (Object.entries(video.tags ?? {}).some(([name, value]) => /^alpha_mode$/i.test(name) && value !== '0')) return
  if (video.side_data_list) return
  if (Number(video.width) * Number(video.height) * packets.length > MOST_PIXELS) return
  const keys = packets.flatMap(({ flags }, i) => (flags.startsWith('K') ? [i] : []))
  if (![...keys, packets.length].some((at, i, all) => at - (all[i - 1] ?? 0) > OFTEN)) return
  // With frames of uneven length, which one a seek lands on differs a little between kinds of files.
  const times = packets.map(({ pts_time }) => Number(pts_time)).sort((a, b) => a - b)
  const steps = times.slice(1).map((time, i) => time - times[i])
  if (Math.max(...steps) - Math.min(...steps) > 2.1e-3) return
  // Where a video doesn't name its colours, Chromium goes by the codec: H.264 and VP8 are BT.709 from 720 lines up and
  // BT.601 below, VP9 and AV1 always BT.601. Named in part, there is no telling.
  const codec = String(video.codec_name)
  const named = ['color_space', 'color_transfer', 'color_primaries'].filter(key => (video[key] ?? 'unknown') !== 'unknown').length
  if (codec === 'h264') return []
  if (video.color_range === 'pc') return
  if ((named === 3 && /^(vp8|vp9|av1)$/.test(codec)) || (named === 0 && codec === 'vp8')) return []
  if (named === 0 && /^(vp9|av1)$/.test(codec)) return BT601
}

let folder: string | undefined
const copies = new Map<string, Promise<Copy | undefined>>()

async function probe(file: string) {
  const entries =
    'stream=codec_type,codec_name,width,height,pix_fmt,color_range,color_space,color_transfer,color_primaries:stream_tags:stream_side_data=rotation:format=format_name,duration,start_time:packet=flags,pts_time'
  const args = ['-v', 'error', '-select_streams', 'v', '-show_entries', entries, '-of', 'json', file]
  return JSON.parse((await run('ffprobe', args, { maxBuffer: 2 ** 28 })).stdout) as Probed
}

async function copy(body: Buffer, name: string): Promise<Copy | undefined> {
  if (!folder) {
    const made = (folder = mkdtempSync(join(tmpdir(), 'evertake-videos-')))
    process.on('exit', () => rmSync(made, { recursive: true, force: true }))
  }
  const source = join(folder, name)
  await writeFile(source, body)
  try {
    const before = await probe(source)
    const colors = copyColors(before)
    if (!colors) return
    // The kind of file it came in, which keeps its times as exact as they were.
    const [extension, type] = before.format.format_name.includes('mp4') ? ['mp4', 'video/mp4'] : ['mkv', 'video/x-matroska']
    const file = `${source}.${extension}`
    const { stderr } = await run('ffmpeg', [
      ...['-y', '-nostats', '-v', 'verbose', '-i', source, '-map', '0:v', '-map', '0:a?', '-c:a', 'copy', '-fps_mode', 'passthrough'],
      ...['-enc_time_base', '1:90000'], // or the times are rounded to its frame rate
      ...['-c:v', 'libx264', '-qp', '0', '-g', '1', '-preset', 'ultrafast', ...colors, '-video_track_timescale', '90000'],
      ...['-movflags', '+faststart', file],
    ], { maxBuffer: 2 ** 28 })
    // ffmpeg names the picture's size once, and again whenever it changes: all would get the first.
    if (stderr.match(/ w:\d+ h:\d+ pixfmt:/g)?.length !== 1) return
    const after = await probe(file)
    const differs = (key: string) => Math.abs(Number(before.format[key]) - Number(after.format[key])) > 2e-3
    const [was, is] = [before, after].map(({ packets }) => packets.map(packet => Number(packet.pts_time)).sort((a, b) => a - b))
    if (is.length !== was.length || is.some((time, i) => !(Math.abs(time - was[i]) < 1e-4))) return
    if (differs('duration') || differs('start_time')) return
    return { file, type, size: (await stat(file)).size }
  } finally {
    rmSync(source, { force: true })
  }
}

const waiting = new WeakMap<Page, Set<Promise<unknown>>>()

/** Waits for the copies being made for a page, which a frame would otherwise be filmed without. */
export async function videosReady(page: Page) {
  const made = waiting.get(page)
  if (made?.size) await Promise.all(made)
}

type Header = { name: string; value: string }
interface Paused {
  requestId: string
  request: { url: string; method: string; headers: Record<string, string> }
  responseStatusCode?: number
  responseHeaders?: Header[]
}

const warn = (url: string, error: { stderr?: string; message?: string }) => {
  const [why] = String(error.stderr || error.message).trim().split('\n').slice(-1)
  console.warn(`! no quick copy could be made of this video, so each frame it plays in takes longer: ${url}\n  ${why}`)
}

/** From now on `page` gets the copies. Only its requests for media are held up: the rest never come by here. */
export async function quickenVideos(page: Page) {
  if (waiting.has(page)) return
  const pending = new Set<Promise<unknown>>()
  waiting.set(page, pending)
  const plays = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.F4001F"'))
  if (!plays) return
  const cdp = await page.context().newCDPSession(page)
  /** What the page was given for each address. */
  const known = new Map<string, { copy: Copy; headers: Header[] }>()

  const serve = async ({ requestId, request }: Paused, range: [number, number | undefined]) => {
    const { copy, headers } = known.get(request.url)!
    const [from, to = Infinity] = range
    const length = Math.max(0, Math.min(to + 1, copy.size, from + PART) - from)
    const file = await open(copy.file)
    const { buffer } = await file.read(Buffer.alloc(length), 0, length, from).finally(() => file.close())
    await cdp.send('Fetch.fulfillRequest', {
      requestId,
      responseCode: length ? 206 : 416,
      responseHeaders: [
        ...headers,
        { name: 'content-type', value: copy.type },
        { name: 'accept-ranges', value: 'bytes' },
        { name: 'content-length', value: String(length) },
        { name: 'content-range', value: length ? `bytes ${from}-${from + length - 1}/${copy.size}` : `bytes */${copy.size}` },
      ],
      body: buffer.toString('base64'),
    })
  }

  /** The whole file, when this response carries it and says how long it is: a live stream never ends. */
  const bodyOf = async ({ requestId, responseStatusCode: status, responseHeaders = [] }: Paused) => {
    const header = (name: string) => responseHeaders.find(header => header.name.toLowerCase() === name)?.value
    const length = Number(header('content-length'))
    if (!(length > 0 && length <= MOST_BYTES)) return
    if (status !== 200 && !(status === 206 && header('content-range') === `bytes 0-${length - 1}/${length}`)) return
    const { body, base64Encoded } = await cdp.send('Fetch.getResponseBody', { requestId })
    return Buffer.from(body, base64Encoded ? 'base64' : 'utf8')
  }

  /** The video's own time limit doesn't run while its copy is being made. */
  const making = (on: boolean) => void page.evaluate(on => window.__demoVideos?.copying(on), on).catch(() => undefined)

  const answer = async (paused: Paused, wait: (work: Promise<unknown>) => void) => {
    const { url, method, headers } = paused.request
    const range = rangeOf(Object.entries(headers).find(([name]) => name.toLowerCase() === 'range')?.[1])
    if (method !== 'GET' || !range) return false
    if (range[0] === 0) {
      // From its start the server is asked each time: there may be another video at the address by now.
      if (paused.responseStatusCode === undefined) return false
      known.delete(url)
      const body = await bodyOf(paused)
      if (!body) return false
      const name = createHash('sha256').update(body).digest('hex')
      if (!copies.has(name)) copies.set(name, copy(body, name).catch(error => void warn(url, error)))
      const work = copies.get(name)!
      wait(work)
      const made = await work
      if (!made) return false
      const own = /^(content-(type|length|range|encoding)|accept-ranges|transfer-encoding)$/i
      known.set(url, { copy: made, headers: paused.responseHeaders!.filter(({ name }) => !own.test(name)) })
    }
    if (!known.has(url)) return false
    await serve(paused, range)
    return true
  }

  cdp.on('Fetch.requestPaused', paused => {
    let copying = false
    const hold = (work: Promise<unknown>) => {
      pending.add(work)
      void work.finally(() => pending.delete(work))
    }
    const done = answer(paused, work => {
      copying = true
      making(true)
      hold(work)
    })
      .catch(() => false)
      // A request can be gone by now, with its page.
      .then(answered => answered || cdp.send('Fetch.continueRequest', { requestId: paused.requestId }))
      .catch(() => undefined)
      .finally(() => copying && making(false))
    // The body of a request that the page gave up never comes.
    hold(Promise.race([done, new Promise(over => setTimeout(over, BODY_MS).unref())]))
  })
  await cdp.send('Fetch.enable', {
    patterns: (['Request', 'Response'] as const).map(requestStage => ({ resourceType: 'Media' as const, requestStage })),
  })
}
