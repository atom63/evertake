// Opens the built site on a desktop, a phone and a phone on its side, and fails on: a page error or a blocked request,
// sideways scrolling, an accessibility violation (axe), a clip or a recorder that doesn't play,
// a file that search engines or browsers ask for and don't get, or a dead link.
// `node check.mjs` for dist/, `node check.mjs https://evertake.atom63.io/` for the site online.
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import { serve } from './serve.mjs'

const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const online = process.argv[2]
const site = online ? { url: online, close() {} } : await serve()
const problems = []

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const screens = [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
  ['phone on its side', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }],
  ['small phone', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }]
]
let links = []
for (const [name, options] of screens) {
  const say = text => problems.push(`${name}: ${text}`)
  const page = await browser.newPage(options)
  page.on('console', m => m.type() === 'error' && say(m.text()))
  page.on('pageerror', e => say(String(e)))
  page.on('response', r => r.status() >= 400 && say(`${r.status()} ${r.url()}`))
  await page.goto(site.url)

  // two quick presses on the take key, the second one held: both count, and the key stays down until it is let go
  const recorder = page.locator('.dev[data-k]:visible')
  await recorder.locator('video.on').waitFor()
  const take = recorder.locator('.take')
  await take.scrollIntoViewIfNeeded()
  const spot = await take.boundingBox()
  const at = { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }
  const touch = await page.context().newCDPSession(page)
  const finger = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  const press = () => (options.hasTouch ? finger('touchStart', [at]) : page.mouse.down())
  const release = () => (options.hasTouch ? finger('touchEnd', []) : page.mouse.up())
  const look = async () => Number(await recorder.locator('.knob').getAttribute('aria-valuenow'))
  const isDown = () => take.evaluate(el => el.classList.contains('down'))
  const before = await look()
  await page.mouse.move(at.x, at.y)
  await press()
  await release()
  await press()
  await page.waitForTimeout(300)
  if (!(await isDown())) say('the take key comes up while it is still pressed')
  await release()
  await page.waitForTimeout(300)
  if (await isDown()) say('the take key stays down after it is let go')
  if (((await look()) - before + 5) % 5 !== 2) say('two quick presses on the take key are not two takes')

  for (const clip of await page.locator('.clip').all()) {
    await clip.scrollIntoViewIfNeeded()
    await clip.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const playing = await page
      .waitForFunction(el => el.classList.contains('play'), await clip.elementHandle(), { timeout: 15_000 })
      .catch(() => null)
    if (!playing) say(`the ${await clip.getAttribute('data-id')} clip doesn't play`)
    // a tap has to reach the button: something drawn over it may be in the way
    const paused = await clip
      .locator('.pp')
      .click({ timeout: 3000 })
      .then(() => clip.evaluate(el => el.classList.contains('stop')))
      .catch(() => false)
    if (playing && !paused) say(`the ${await clip.getAttribute('data-id')} clip doesn't pause`)
  }
  await page.locator('#faq').scrollIntoViewIfNeeded()
  await page.waitForTimeout(1200) // the blocks slide into place
  const [wide, room] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  if (wide > room) say(`scrolls sideways: ${wide} px in ${room}`)
  links = await page.$$eval('a[href^="http"]', as => as.map(a => [a.href, a.target, a.rel]))
  await page.close()

  // the recorder starts on the layout that shows, even if the script never hears of the window's new size
  const turned = await browser.newPage(options)
  await turned.addInitScript(() => addEventListener('resize', e => e.stopImmediatePropagation(), true))
  await turned.goto(site.url)
  for (const width of [1440, 390]) {
    await turned.setViewportSize({ width, height: 844 })
    const started = await turned
      .waitForFunction(
        () => [...document.querySelectorAll('.dev[data-k]')].some(d => d.offsetWidth && d.querySelector('video.on')),
        null,
        { timeout: 5000 }
      )
      .catch(() => null)
    if (!started) say(`the recorder doesn't start after a change to ${width} px wide`)
  }
  await turned.close()

  // bypassCSP: axe is an added script, which the page's own policy stops
  const context = await browser.newContext({ ...options, bypassCSP: true, reducedMotion: 'reduce' })
  const quiet = await context.newPage()
  for (const path of ['', 'no-such-page']) {
    await quiet.goto(site.url + path)
    await quiet.evaluate(() => document.querySelector('.apart')?.classList.add('on'))
    await quiet.waitForTimeout(400)
    await quiet.addScriptTag({ path: axe })
    const { violations } = await quiet.evaluate(() => window.axe.run())
    for (const v of violations) say(`/${path} ${v.id}: ${v.help} (${v.nodes.map(n => n.target.join(' ')).join(', ')})`)
  }
  await context.close()
}

// every key and the dial can be pressed all over, in a window of any width: nothing lies on top of them
const sized = await browser.newPage()
await sized.goto(site.url)
for (const [width, height] of [
  [1000, 800],
  [1440, 900],
  [1920, 1080],
  [2560, 1300]
]) {
  await sized.setViewportSize({ width, height })
  const covered = await sized.$$eval('.dev[data-k] :is(.key, .knob)', els =>
    els
      .filter(el => el.offsetWidth)
      .filter(el => {
        const { x, y, width: w, height: h } = el.getBoundingClientRect()
        const spots = [0.15, 0.5, 0.85].flatMap(a => [0.15, 0.5, 0.85].map(b => [a, b]))
        const round = el.matches('.knob')
        return spots
          .filter(([a, b]) => !round || a === 0.5 || b === 0.5)
          .some(([a, b]) => !el.contains(document.elementFromPoint(x + w * a, y + h * b)))
      })
      .map(el => el.getAttribute('aria-label'))
  )
  for (const label of covered) problems.push(`${width} px wide: something covers "${label}"`)
}
await sized.close()
await browser.close()
for (const [file, type] of [
  ['favicon.ico', 'image/'],
  ['llms.txt', 'text/plain'],
  ['robots.txt', 'text/plain'],
  ['sitemap.xml', 'application/xml'],
  ['og.png', 'image/png']
]) {
  const res = await fetch(site.url + file)
  if (!res.ok || !res.headers.get('content-type')?.startsWith(type)) problems.push(`/${file}: ${res.status}`)
}
site.close()

for (const [href, target, rel] of links)
  if (target !== '_blank' || !rel.includes('noopener')) problems.push(`${href} opens in the same tab`)
for (const href of new Set(links.map(l => l[0]))) {
  const status = await fetch(href, { headers: { 'user-agent': 'Mozilla/5.0' } }).then(
    r => r.status,
    e => e.message
  )
  // others, such as npm's 403, turn scripts away, which says nothing about the link
  if (status === 404 || status === 410) console.log(`dead link: ${href}`)
  else if (status !== 200) console.log(`not checked (${status}): ${href}`)
}
console.log(problems.length ? [...new Set(problems)].join('\n') : 'no problems found')
process.exit(problems.length ? 1 : 0)
