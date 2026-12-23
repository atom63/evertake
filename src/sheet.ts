import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Browser } from 'playwright'
import { PHONE_WIDTH, storyboardGrid, storyboardTimes } from './draft.ts'
import { ffmpeg, probe } from './ffmpeg.ts'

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

/**
 * Writes a video's contact sheet: a tile at even steps or, with `beats`, a storyboard of those moments. The browser lays it
 * out, because an ffmpeg without FreeType (Homebrew's) can't write the times.
 */
export async function makeSheet(browser: Browser, video: string, out: string, beats?: number[]) {
  const { width: across, height: down, seconds, fps } = probe(video)
  let { columns, width, step } = sheetGrid(seconds, down > across)
  let pick = `fps=1/${step}`
  let timeOf = (tile: number) => tile * step
  if (beats) {
    const grid = storyboardGrid(down > across, down === across)
    const shown = [...new Set(storyboardTimes(beats, seconds, grid.most).map(time => Math.round(time * fps)))]
    columns = grid.columns
    width = PHONE_WIDTH
    pick = `select='${shown.map(n => `eq(n,${n})`).join('+')}'`
    timeOf = tile => shown[tile] / fps
  }
  const dir = mkdtempSync(join(tmpdir(), 'evertake-sheet-'))
  const page = await browser.newPage()
  try {
    ffmpeg('-i', video, '-vf', `${pick},setpts=N/FRAME_RATE/TB,scale=${width}:-1`, '-q:v', '2', join(dir, '%03d.jpg'))
    const tiles = readdirSync(dir).sort()
    writeFileSync(
      join(dir, 'sheet.html'),
      `<!doctype html><style>
        body { margin: 0; display: grid; grid-template-columns: repeat(${columns}, ${width}px); background: #000; }
        div { position: relative; }
        img { display: block; }
        b { position: absolute; left: 4px; top: 4px; padding: 1px 6px; background: #000; color: #ff0; font: 600 16px/22px system-ui, sans-serif; }
      </style>${tiles.map((tile, i) => `<div><img src="${tile}"><b>${timeOf(i).toFixed(1)} s</b></div>`).join('')}`
    )
    await page.setViewportSize({ width: columns * width, height: 100 })
    await page.goto(pathToFileURL(join(dir, 'sheet.html')).href)
    await page.screenshot({ path: out, type: 'jpeg', quality: 88, fullPage: true })
  } finally {
    await page.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
