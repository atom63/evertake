// What moves on the page's clock but isn't the page's own animation: view transitions, pages in an iframe, and a cursor on
// a path of the scene's. Part of e2e.mjs; alone:
// `node -e "import('./scripts/e2e-page-time.mjs').then(m => m.checkPageTime())"`.
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Director } from '../dist/director.js'
import { launchChromium } from '../dist/setup.js'

const CHANGES = {
  'at once': 'change => change()',
  'after an animation frame': 'change => new Promise(done => requestAnimationFrame(() => done(change())))',
  // Longer than a frame waits for it in real time, so the page's clock has to bring it.
  'after a timer': 'change => new Promise(done => setTimeout(() => done(change()), 100))',
  'after a message': `change => new Promise(done => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => done(change())
    port2.postMessage(1)
  })`,
}

const framed = src => `<style>body { margin: 0 }</style>
  <iframe src="${src}" style="position:fixed;left:40px;top:30px;width:200px;height:120px;border:5px solid;padding:10px"></iframe>`

const PAGES = {
  '/': `<style>body { margin: 0 } ::view-transition-group(*) { animation-duration: .5s }</style>
    <button id="go" style="position:fixed;left:20px;top:20px;width:100px;height:40px">go</button>
    <script>
      window.log = []
      window.change = how => {
        const transition = document.startViewTransition(() => how(() => void (document.body.style.background = 'gold')))
        transition.ready.then(() => log.push('ready'), error => log.push(String(error)))
        transition.finished.then(() => log.push('finished'))
      }
    </script>`,
  '/outer': '<iframe src="/inner" style="border:0"></iframe>',
  '/framed': framed('/button'),
  '/button': '<style>body { margin: 0 }</style><button style="position:fixed;left:20px;top:20px;width:100px;height:40px">in</button>',
  '/inner': `<style>@keyframes go { to { transform: translateX(100px) } } #css { width: 9px; height: 9px; background: red; animation: go 10s linear }</style>
    <div id="css"></div>
    <script>
      window.ticks = 0
      setInterval(() => (ticks += 1), 100)
      window.web = document.getElementById('css').animate({ opacity: [0, 1] }, 10000)
    </script>`,
}

async function film(browser, baseUrl, path, options, run) {
  const dir = mkdtempSync(join(tmpdir(), 'evertake-page-time-'))
  const page = await browser.newPage({ viewport: { width: 320, height: 200 } })
  try {
    await Director.prepare(page, undefined, undefined, false, options.viewTransitions)
    await page.goto(baseUrl + path)
    await options.setup?.(page)
    const d = new Director(page, dir, { captions: false, capture: { width: 320, maxScale: 1 }, ...options })
    await d.start()
    await run(d, page)
    await d.stop()
  } finally {
    await page.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function checkPageTime() {
  const failures = []
  const server = createServer(({ url }, response) => {
    const answer = () => response.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html>${PAGES[url] ?? ''}`)
    setTimeout(answer, url === '/slow' ? 1500 : 0)
  })
  await new Promise(done => server.listen(0, done))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  PAGES['/framed-other'] = framed(`http://localhost:${server.address().port}/button`)
  PAGES['/framed-shadow'] = `<div><template shadowrootmode="open">${PAGES['/framed-other']}</template></div>`
  const [fast, limited] = await Promise.all([launchChromium(false), launchChromium(true)])
  const near = (what, got, want, by) => {
    if (!(Math.abs(got - want) <= by)) failures.push(`${what}: ${got}, not ${want}`)
  }
  try {
    for (const [name, how] of Object.entries(CHANGES))
      await film(limited, baseUrl, '/', {}, async (d, page) => {
        const log = () => page.evaluate('log.join()')
        await d.hold(100)
        await page.evaluate(`addEventListener('mousemove', e => (window.mouse = e.clientX)); change(${how})`)
        // The cursor goes on while the page changes, which takes no mouse events then.
        const began = Date.now()
        await d.moveTo(70, 40, 300)
        if (Date.now() - began > 3500) failures.push(`view transition ${name}: the cursor waited for the page`)
        if ((await page.evaluate('mouse')) !== 70) failures.push(`view transition ${name}: the page lost the cursor`)
        if ((await log()) !== 'ready') return failures.push(`view transition ${name}: "${await log()}" after 300 ms`)
        const times = () => page.evaluate('document.getAnimations().filter(a => a.effect.pseudoElement).map(a => a.currentTime)')
        const before = await times()
        // Moving the camera changes what a screenshot asks for, and must not end the transition.
        await d.focus('#go')
        await d.hold(100)
        const after = await times()
        if (!before.length) failures.push(`view transition ${name}: no animations`)
        before.forEach((time, i) => near(`view transition ${name}, moved on by`, after[i] - time, 100, 0.1))
        await d.hold(400)
        if ((await log()) !== 'ready,finished') failures.push(`view transition ${name}: "${await log()}" at its end`)
      })

    // One that waits for the network, longer than a frame does, lasts about as long in the video.
    await film(limited, baseUrl, '/', {}, async (d, page) => {
      await page.evaluate("change(change => fetch('/slow').then(change))")
      await d.hold(100)
      const begin = d.now()
      await d.click(page.locator('#go'))
      if (d.now() - begin > 3) failures.push(`view transition after a request: a click took ${d.now() - begin} s`)
    })

    const refused = film(fast, baseUrl, '/', { viewTransitions: false }, async (d, page) => {
      await page.evaluate(`change(${CHANGES['at once']})`)
      await d.hold(100)
    })
    const error = await refused.then(() => 'nothing', String)
    if (!error.includes('viewTransitions: true')) failures.push(`a view transition in a browser that can't show it: ${error}`)

    // One that `setup` starts isn't filmed, so it is no reason to fail, and the page still changes.
    const setup = page => page.evaluate(`change(${CHANGES['at once']})`)
    await film(fast, baseUrl, '/', { viewTransitions: false, setup }, async (d, page) => {
      await d.hold(100)
      if ((await page.evaluate('document.body.style.background')) !== 'gold') failures.push('a skipped view transition changed nothing')
    })

    await film(fast, baseUrl, '/outer', {}, async (d, page) => {
      const look = () =>
        page.frames()[1].evaluate(() => ({ now: performance.now(), ticks, times: document.getAnimations().map(a => a.currentTime) }))
      const check = async where => {
        const before = await look()
        await d.hold(1000)
        const after = await look()
        near(`${where}: its clock moved on by`, after.now - before.now, 1000, 0.1)
        near(`${where}: its timer fired`, after.ticks - before.ticks, 10, 0)
        if (after.times.length !== 2) failures.push(`${where}: ${after.times.length} animations, not 2`)
        after.times.forEach((time, i) => near(`${where}: an animation moved on by`, time - before.times[i], 1000, 0.1))
      }
      await check('iframe')
      // One that comes while the scene is filmed.
      await page.evaluate(() => {
        document.querySelector('iframe').remove()
        document.body.appendChild(document.createElement('iframe')).src = '/inner'
      })
      await page.frames()[1].waitForURL('**/inner')
      await d.hold(100)
      await check('new iframe')
    })

    // One cursor, drawn by the outer page, also for what the mouse does in a frame.
    for (const [where, path] of [
      ['a frame', '/framed'],
      ['a frame of another origin', '/framed-other'],
      ['a frame of another origin in a shadow root', '/framed-shadow'],
    ])
      await film(fast, baseUrl, path, { cursor: { x: 100, y: 120 } }, async (d, page) => {
        const cursors = async () => {
          const drawn = []
          for (const frame of page.frames())
            drawn.push(await frame.evaluate(() => __demoLayer.querySelectorAll('#demo-cursor').length))
          return drawn.join()
        }
        if ((await cursors()) !== '1,0') failures.push(`cursors in the page and ${where}: ${await cursors()}`)
        const ring = () =>
          page.evaluate(() => [...__demoLayer.querySelectorAll('.demo-press')].map(el => `${el.style.left} ${el.style.top}`).join())
        await d.click(page.frames()[1].locator('button'))
        // 40 + 5 + 10 + the button's middle, 70; and 30 + 5 + 10 + 40. Playwright leaves the border and the padding out of
        // the place of something in a frame of another origin, so there the press only has to be where the cursor is.
        const want = path === '/framed' ? '125px 85px' : `${d.x}px ${d.y}px`
        if ((await ring()) !== want) failures.push(`a press in ${where} shows at "${await ring()}", not ${want}`)
        if (await page.evaluate(() => __demoLayer.querySelector('#demo-cursor').hasAttribute('data-down')))
          failures.push(`the cursor stayed down after a press in ${where}`)
        if (d.presses.length !== 1) failures.push(`a press in ${where} made ${d.presses.length} click sounds, not 1`)
      })

    await film(fast, baseUrl, '/', {}, async (d, page) => {
      await page.evaluate(() => {
        window.seen = []
        for (const type of ['mousedown', 'mouseup']) addEventListener(type, e => seen.push(`${type}@${e.clientX}`))
      })
      const shown = []
      const begin = d.now()
      await d.path(async (t, time) => {
        const at = await page.evaluate(() => new DOMMatrix(__demoLayer.querySelector('#demo-cursor').style.transform).e)
        shown.push({ at, x: 100 + 40 * t * t, time })
        return { x: shown.at(-1).x, y: 150, down: t < 1 }
      }, 0.9)
      near('path: length', d.now() - begin, 0.9, 1e-6)
      near('path: frames', shown.length, 54, 0)
      near('path: seconds at its end', shown.at(-1).time, 0.9, 1e-6)
      shown.slice(1).forEach(({ at }, i) => near(`path: the cursor in frame ${i + 1}`, at, shown[i].x, 0.01))
      const seen = (await page.evaluate('seen')).join()
      if (seen !== 'mousedown@100,mouseup@140') failures.push(`path: the page got ${seen}`)
      // A second path goes on with the button as the first left it.
      const at = (x, down) => () => ({ x, y: 150, down })
      await page.evaluate('seen.length = 0')
      await d.path(at(10, false), 0.1)
      await d.path(at(20, true), 0.1)
      await d.path(at(30, true), 0.1)
      await d.path(at(40, false), 0)
      const pressed = (await page.evaluate('seen')).join()
      if (pressed !== 'mousedown@20,mouseup@40') failures.push(`path after path: the page got ${pressed}`)
    })
  } finally {
    await Promise.all([fast.close(), limited.close()])
    server.close()
  }
  if (failures.length) throw new Error(`the page's time is off\n${failures.join('\n')}`)
  console.log('view transitions, iframes and cursor paths: ok')
}
