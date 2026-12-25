// The cursor stays in a zoomed shot and catches a moving target, and the page never scrolls under a moving camera, on both
// clocks: films a blank page with a real Director
// and checks where the cursor was. Part of e2e.mjs; alone:
// `node -e "import('./scripts/e2e-cursor.mjs').then(m => m.checkCursorInShot())"`.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ARROW, shotRect } from '../dist/camera.js'
import { Director } from '../dist/director.js'
import { launchChromium } from '../dist/setup.js'

const viewport = { width: 1440, height: 900 }
const middle = { x: 720, y: 450 }
const shot = shotRect({ zoom: 1.73, cx: 0.5, cy: 0.5 }, viewport)

const cases = {
  // The camera leaves a resting cursor behind.
  async rest(d) {
    await d.focus({ x: 300, y: 250 }, 1.73)
    await d.hold(1300)
  },
  // Moves along the top edge, where the arc would swing out.
  async arc(d) {
    await d.focus(middle, 1.73)
    await d.hold(900)
    await d.moveTo(shot.right - 60, shot.top + 4)
    await d.moveTo(shot.left + 60, shot.top + 4)
    await d.moveTo(shot.right - 60, shot.top + 4)
  },
  // Just inside the right edge: the point is in shot, the arrow is not.
  async edge(d) {
    await d.focus(middle, 1.73)
    await d.hold(900)
    await d.moveTo(shot.right - 2, 450)
    await d.hold(900)
  },
  // Straight on to a far target while the camera is still going in.
  async early(d) {
    await d.focus({ x: 300, y: 250 }, 1.73)
    await d.moveTo(1300, 800)
    await d.press()
    await d.focus({ x: 200, y: 200 }, 1.44)
    await d.moveTo(200, 200)
    await d.hold(900)
  },
  // Targets below the fold: the page scrolls first and the camera moves after, once, straight to where the target is.
  async scroll(d) {
    const { page } = d
    const wheel = d.wheel.bind(d)
    d.wheel = step => {
      if (d.cameraLeft() > 1e-3) throw new Error('scroll: the page scrolled while the camera was moving')
      return wheel(step)
    }
    const button = (id, top, left = 600) => `<button id="${id}" style="position:absolute;left:${left}px;top:${top}px;width:200px;height:40px">${id}</button>`
    await page.setContent(`<body style="margin:0;height:4000px;background:#eee">${button('one', 1500)}${button('two', 2600, 1200)}${button('three', 3700)}`)
    const aimed = async id => {
      const box = await page.locator(`#${id}`).boundingBox()
      const at = shotRect(d.camera, viewport)
      if (box.y < at.top || box.y + box.height > at.bottom) throw new Error(`scroll: the camera missed "${id}"`)
    }
    await d.focus(page.locator('#one'), 'close')
    await aimed('one')
    await d.hover(page.locator('#one'))
    await d.frame(['#two'], 'close')
    await aimed('two')
    await d.hover(page.locator('#two'))
    // The camera pulls back, and a click right after it has to scroll.
    d.wide()
    await d.click(page.locator('#three'))
    // A sheet sliding in from below the window is not scrolled to.
    const at = await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<div id="sheet" style="position:fixed;left:500px;bottom:0;width:400px;height:200px">Saved</div>')
      document.querySelector('#sheet').animate([{ transform: 'translateY(100%)' }, {}], { duration: 400 })
      return scrollY
    })
    await d.focus(page.locator('#sheet'))
    if ((await page.evaluate(() => scrollY)) !== at) throw new Error('scroll: a fixed sheet scrolled the page behind it')
  },
  // A target under a fixed header is scrolled clear of it, in a shot that has it. A camera move waits for a scroll in a
  // frame or a shadow root, and not for a ticker that never stops.
  async covered(d) {
    const { page } = d
    await page.setContent(`<body style="margin:0;height:4000px;background:#eee">
      <header style="position:fixed;inset:0 0 auto;height:64px;background:#ccc"></header>
      <button style="position:absolute;left:600px;top:1010px;width:200px;height:40px" onclick="document.title = 'clicked'">Go</button>
      <iframe style="position:absolute;left:100px;top:1200px;width:500px;height:400px" srcdoc="<body style='height:3000px'>"></iframe>
      <div id="host" style="position:absolute;left:700px;top:1200px"></div>
      <div id="ticker" style="position:absolute;left:900px;top:900px;width:400px;height:250px;overflow:hidden"><p style="height:90000px"></div>`)
    await page.evaluate(() => {
      scrollTo(0, 1000)
      const root = document.querySelector('#host').attachShadow({ mode: 'open' })
      root.innerHTML = '<div style="width:400px;height:300px;overflow:auto"><p style="height:3000px"></div>'
      window.glide = (move, ms, from = performance.now()) => {
        const step = () => {
          const t = performance.now() - from
          move(t)
          if (t < ms) requestAnimationFrame(step)
        }
        step()
      }
    })
    await d.focus(page.locator('button'))
    await d.click(page.locator('button'))
    if ((await page.title()) !== 'clicked') throw new Error('covered: a fixed header got the click')
    d.wide()
    await d.hold(1500)
    const late = async what => {
      await d.hold(60)
      const from = d.now()
      await d.focus({ x: 720, y: 450 })
      await d.hold(1500)
      const waited = d.moves.at(-1).start - from
      d.wide()
      await d.hold(1500)
      if (d.slips.length) throw new Error(`covered: ${what} scrolled under the camera`)
      return waited
    }
    await page.evaluate(() => glide(t => document.querySelector('iframe').contentWindow.scrollTo(0, t), 500))
    if ((await late('a frame')) < 0.35) throw new Error('covered: the camera did not wait for a frame')
    await page.evaluate(() => glide(t => (document.querySelector('#host').shadowRoot.firstChild.scrollTop = t), 500))
    if ((await late('a shadow root')) < 0.35) throw new Error('covered: the camera did not wait for a shadow root')
    await page.evaluate(() => glide(t => (document.querySelector('#ticker').scrollTop = t / 5), 1e9))
    await d.hold(1800)
    if ((await late('a ticker')) > 0.1) throw new Error('covered: the camera waited for a ticker')
  },
  // A dialog still sliding in when the cursor, right beside its controls, sets off: each is pressed where it ends up.
  async late(d) {
    const open = control =>
      d.page.evaluate(html => {
        document.body.innerHTML = `<div style="position:fixed;left:600px;top:400px">${html}</div>`
        document.body.firstChild.animate([{ transform: 'translateY(60px)' }, {}], { duration: 700, easing: 'ease-out' })
      }, control)
    await d.moveTo(700, 480)
    await open('<input id="field" style="width:200px;height:24px">')
    await d.type(d.page.locator('#field'), 'typed', 20)
    const typed = await d.page.locator('#field').inputValue()
    if (typed !== 'typed') throw new Error(`late: the field got "${typed}"`)
    await d.moveTo(700, 480)
    await open('<input id="range" type="range" value="0" style="width:200px;height:24px;margin:0">')
    await d.drag(d.page.locator('#range'), [0.5, 1], { msPerStop: 200, pause: 50 })
    const value = await d.page.locator('#range').inputValue()
    if (value !== '100') throw new Error(`late: the slider went to ${value}`)
    // Hovering brings up a second element with the same text.
    await d.page.evaluate(() => {
      document.body.innerHTML = '<button>Export</button>'
      const button = document.body.firstChild
      button.onmouseenter = () => document.body.insertAdjacentHTML('beforeend', '<p>Export</p>')
      button.onclick = () => (document.title = 'clicked')
    })
    await d.click(d.page.getByText('Export'))
    if ((await d.page.title()) !== 'clicked') throw new Error('late: a tooltip kept the button from its click')
  },
}

export async function checkCursorInShot(clocks = ['frames', 'slowmo']) {
  const dir = mkdtempSync(join(tmpdir(), 'evertake-cursor-'))
  const failures = []
  const { warn } = console
  let label = ''
  console.warn = message => failures.push(`${label}: ${String(message).trim()}`)
  try {
    for (const clock of clocks) {
      const browser = await launchChromium(clock === 'slowmo')
      for (const [name, run] of Object.entries(cases)) {
        label = `${clock} ${name}`
        const started = Date.now()
        const page = await browser.newPage({ viewport })
        await Director.prepare(page)
        await page.setContent('<body style="margin:0;height:900px;background:#eee">')
        const d = new Director(page, join(dir, `${clock}-${name}`), { clock, slowmo: 2, captions: false, capture: { width: 480, maxScale: 1 } })
        await d.start()
        await run(d)
        const end = await d.stop()
        await d.encode(join(dir, `${clock}-${name}.mp4`), end)
        const last = shotRect(d.camera, viewport)
        if (d.x < last.left || d.y < last.top || d.x > last.right - ARROW + 1 || d.y > last.bottom - ARROW + 1)
          failures.push(`${label}: ends at ${d.x.toFixed()}, ${d.y.toFixed()}, not wholly in the shot`)
        console.log(`cursor in shot, ${label}: ${((Date.now() - started) / 1000).toFixed(0)} s`)
        await page.close()
      }
      await browser.close()
    }
  } finally {
    console.warn = warn
    rmSync(dir, { recursive: true, force: true })
  }
  if (failures.length) throw new Error(`the cursor left the shot\n${failures.join('\n')}`)
  console.log(`cursor in shot: ok on clock ${clocks.join(' and ')}`)
}
