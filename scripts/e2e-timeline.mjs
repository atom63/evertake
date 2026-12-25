// Web Animations keep the page's time: one told when to start, as Motion does it, is where it should be in each frame,
// whichever clock the page read the time from. Part of e2e.mjs; alone:
// `node -e "import('./scripts/e2e-timeline.mjs').then(m => m.checkStartTimes())"`.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Director } from '../dist/director.js'
import { launchChromium } from '../dist/setup.js'

const PAGE = `data:text/html,${encodeURIComponent('<!doctype html><title>start times</title><body></body>')}`

/** Starts one animation for each way of saying "now", and one that is to start 200 ms later. */
function animate() {
  const start = time => {
    const animation = document.body.appendChild(document.createElement('div')).animate({ opacity: [0, 1] }, 1000)
    if (time !== undefined) animation.startTime = time
    return animation
  }
  const timeline = start(document.timeline.currentTime)
  window.began = performance.now()
  window.animations = {
    'the page clock': start(performance.now()),
    'the timeline': timeline,
    "another's start": start(timeline.startTime),
    'no start time': start(),
    'a later start': start(performance.now() + 200),
  }
}

export async function checkStartTimes() {
  const dir = mkdtempSync(join(tmpdir(), 'evertake-timeline-'))
  const browser = await launchChromium(false)
  const failures = []
  try {
    const tab = await browser.newPage({ viewport: { width: 320, height: 200 } })
    await Director.prepare(tab)
    await tab.goto(PAGE)
    const d = new Director(tab, dir, { every: 6, captions: false, capture: { width: 320, maxScale: 1 } })
    await d.start()
    const check = async where => {
      // Long enough for a timeline that stands still to be well behind.
      await d.hold(1500)
      await tab.evaluate(animate)
      for (let i = 0; i < 2; i += 1) {
        await d.hold(300)
        const { age, times, starts } = await tab.evaluate(() => ({
          age: performance.now() - window.began,
          times: Object.entries(window.animations).map(([name, { currentTime }]) => [name, currentTime]),
          starts: window.animations['the timeline'].startTime - window.began,
        }))
        for (const [name, time] of times) {
          const want = name === 'a later start' ? age - 200 : age
          if (Math.abs(time - want) > 1) failures.push(`${where}, ${name}: at ${time} ms, not ${want}`)
        }
        if (Math.abs(starts) > 1) failures.push(`${where}: startTime reads ${starts} ms off`)
      }
    }
    await check('first page')
    await tab.goto(`${PAGE}#2`.replace('start', 'next'))
    await check('next page')
    await d.stop()
  } finally {
    await browser.close()
    rmSync(dir, { recursive: true, force: true })
  }
  if (failures.length) throw new Error(`animations are off the page's clock\n${failures.join('\n')}`)
  console.log('animations with a start time: ok')
}
