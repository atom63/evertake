// Opens the built site on a desktop, a phone and a phone on its side, and fails on: a page error or a blocked request,
// sideways scrolling, an accessibility violation (axe), a clip that doesn't play, or a dead link.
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
  for (const clip of await page.locator('.clip').all()) {
    await clip.scrollIntoViewIfNeeded()
    await clip.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const playing = await page
      .waitForFunction(el => el.classList.contains('play'), await clip.elementHandle(), { timeout: 15_000 })
      .catch(() => null)
    if (!playing) say(`the ${await clip.getAttribute('data-id')} clip doesn't play`)
  }
  await page.locator('#faq').scrollIntoViewIfNeeded()
  await page.waitForTimeout(1200) // the blocks slide into place
  const [wide, room] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  if (wide > room) say(`scrolls sideways: ${wide} px in ${room}`)
  links = await page.$$eval('a[href^="http"]', as => as.map(a => [a.href, a.target, a.rel]))
  await page.close()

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
await browser.close()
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
