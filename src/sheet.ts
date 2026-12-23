import { execFileSync } from 'node:child_process'
import { PHONE_WIDTH, storyboardGrid, storyboardTimes } from './draft.ts'

/**
 * The grid of a contact sheet (`evertake sheet`): a tile every half second, further apart for a video longer than
 * about 15 seconds, so a quick press shows and the sheet has no empty half.
 */
export function sheetGrid(seconds: number, portrait: boolean) {
  const columns = portrait ? 8 : 5
  const most = portrait ? 32 : 30
  const step = Math.max(0.5, Math.ceil((seconds / most) * 10) / 10)
  const tiles = Math.min(most, Math.max(1, Math.ceil(seconds / step)))
  return { step, columns, rows: Math.ceil(tiles / columns), width: portrait ? 240 : 384 }
}

/** Writes a video's contact sheet: a tile at even steps or, with `beats`, a storyboard of those moments. */
export function makeSheet(video: string, out: string, beats?: number[]) {
  const info = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', video],
    { encoding: 'utf8' }
  )
  const { streams, format } = JSON.parse(info) as {
    streams: { width: number; height: number; r_frame_rate: string }[]
    format: { duration: string }
  }
  const { width = 1, height = 1, r_frame_rate = '60/1' } = streams[0] ?? {}
  const seconds = Number(format.duration)
  let grid = sheetGrid(seconds, height > width)
  let pick = `fps=1/${grid.step}`
  if (beats) {
    const { columns, most } = storyboardGrid(height > width, height === width)
    const [frames, per] = r_frame_rate.split('/').map(Number)
    const times = storyboardTimes(beats, seconds, most)
    const shown = [...new Set(times.map(time => Math.round((time * frames) / per)))]
    grid = { step: 0, columns, rows: Math.ceil(shown.length / columns), width: PHONE_WIDTH }
    pick = `select='${shown.map(n => `eq(n,${n})`).join('+')}'`
  }
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-i',
      video,
      '-vf',
      `${pick},scale=${grid.width}:-1,drawtext=text='%{pts\\:hms}':x=4:y=4:fontsize=18:fontcolor=yellow:box=1:boxcolor=black,tile=${grid.columns}x${grid.rows}`,
      '-frames:v',
      '1',
      out,
    ],
    { stdio: 'inherit' }
  )
}
