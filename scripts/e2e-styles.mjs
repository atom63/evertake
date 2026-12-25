// No page's styles reach what evertake draws in it: the same scene, on a page with none and on one that restyles
// everything, has to come out as the same picture. Part of e2e.mjs; alone:
// `node -e "import('./scripts/e2e-styles.mjs').then(m => m.checkPageStyles())"`.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Director } from '../dist/director.js'
import { launchChromium } from '../dist/setup.js'

/** Below this many dB two frames differ. The edges of what moves are rastered a shade apart (48); a cursor that is gone is 31. */
const SAME = 43

const viewport = { width: 640, height: 400 }
const AVATAR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#c40"/></svg>')}`

/** A common reset (joshwcomeau.com's makes the cursor vanish) and then the worst a page could do, on all but its own parts. */
const STYLES = `
  img, picture, video, canvas, svg { display: block; max-width: 100% }
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0 }
  :not(html, head, head *, body, .own, .own *) {
    display: none !important; max-width: 1px !important; opacity: .2 !important; fill: red !important; color: red !important;
    background: red !important; border: 9px solid red !important; font: 40px serif !important; letter-spacing: 9px !important;
    transform: scale(3) !important; animation: none !important; transition: none !important; filter: blur(9px) !important;
  }`

const PAGE = `<!doctype html><style>
  body { margin: 0; background: #ddd } .own { position: absolute; box-sizing: border-box; margin: 0 }
  #card::before { content: '★'; color: #c40 }
</style>
<button class="own" style="left:40px;top:40px;width:120px;height:40px;padding:0">Press</button>
<select class="own" style="left:240px;top:40px;width:120px;height:30px;padding:0;color:#000;background:#fff;font:14px sans-serif"><option class="own">One<option class="own">Two<option class="own">Three</select>
<div class="own" id="card" draggable="true" style="left:40px;top:200px;width:120px;height:50px;padding:0;background:#fff;font:14px sans-serif">Card</div>
<div class="own" id="drop" style="left:400px;top:200px;width:200px;height:150px;background:#ccc"></div>
<script>document.querySelector('#drop').ondragover = event => event.preventDefault()</script>`

async function scene(d, file) {
  const { page } = d
  await d.click(page.locator('button'))
  await d.mark(page.locator('button'), 'shift 0 → 1')
  await d.annotate(page.locator('#drop'), 'Drop it here')
  await d.hold(700)
  await d.unmark()
  await d.annotate()
  await d.select(page.locator('select'), 'Three')
  await d.dragTo(page.locator('#card'), page.locator('#drop'))
  await d.dropFiles(page.locator('#drop'), file)
  await d.hold(200)
}

export async function checkPageStyles() {
  const dir = mkdtempSync(join(tmpdir(), 'evertake-styles-'))
  const browser = await launchChromium(false)
  const failures = []
  try {
    const file = join(dir, 'report.pdf')
    writeFileSync(file, 'x')
    const film = async (name, styles, pointer) => {
      const tab = await browser.newPage({ viewport })
      await Director.prepare(tab, undefined, pointer)
      await tab.setContent(PAGE)
      if (styles) await tab.addStyleTag({ content: styles })
      const d = new Director(tab, join(dir, name), { pointer, every: 6, capture: { width: 640, maxScale: 1 } })
      await d.start()
      await scene(d, file)
      await d.stop()
      await tab.close()
      return join(dir, name, 'frames')
    }
    const pointers = [
      { style: 'arrow', name: 'Ada', avatar: AVATAR },
      { style: 'touch', click: 'ink' },
      { style: 'dot', click: 'ripple' },
    ]
    await Promise.all(
      pointers.map(async pointer => {
        const plain = await film(`${pointer.style}-plain`, '', pointer)
        const styled = await film(`${pointer.style}-styled`, STYLES, pointer)
        const [count, other] = [plain, styled].map(folder => readdirSync(folder).length)
        const log = join(dir, `${pointer.style}.log`)
        execFileSync('ffmpeg', ['-v', 'error', '-i', join(plain, '%05d.jpg'), '-i', join(styled, '%05d.jpg'), '-lavfi', `psnr=stats_file=${log}`, '-f', 'null', '-'])
        const worst = Math.min(...[...readFileSync(log, 'utf8').matchAll(/psnr_avg:(\S+)/g)].map(([, db]) => (db === 'inf' ? Infinity : Number(db))))
        const ok = count > 30 && count === other && worst > SAME
        if (!ok) failures.push(`${pointer.style}: ${count} frames, ${other} with styles, ${worst} dB apart at most`)
        console.log(`page styles, ${pointer.style}: ${ok ? 'ok' : 'NO'}, ${count} frames, ${worst} dB`)
      })
    )
  } finally {
    await browser.close()
    if (process.env.KEEP) console.log(dir)
    else rmSync(dir, { recursive: true, force: true })
  }
  if (failures.length) throw new Error(`the page's styles changed what evertake draws\n${failures.join('\n')}`)
}
