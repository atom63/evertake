// The scenes behind every video on the site. record.mjs has the look, format and size of each.
import { fileURLToPath } from 'node:url'
import { scenes as shortlistScenes } from '../../examples/shortlist/demo/scenes.ts'
import type { ComparisonScene, Director, Scene } from '../../src/index.ts'

type Page = Director['page']
const open = (path: string, ready: string) => async (page: Page, baseUrl: string) => {
  await page.goto(new URL(path, baseUrl).href)
  await page.waitForSelector(ready)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
}

/** The videos on the recorder's screen: the same steps on the app before and after its redesign. */
const release = (id: 'old' | 'new'): Scene => ({
  id: `release-${id}`,
  title: 'release board',
  setup: open(`release.html?v=${id === 'old' ? 1 : 2}`, '.card'),
  async run(d) {
    const item = d.page.getByLabel('Item')
    d.caption('add what comes next')
    await d.hold(500)
    await d.focus(item)
    await d.type(item, 'Keyboard shortcuts', 60)
    d.wide()
    await d.click(d.page.getByRole('button', { name: 'Add' }))
    d.caption('drag it over when it ships')
    await d.hold(600)
    const card = d.page.locator('.card', { hasText: 'Keyboard shortcuts' })
    await d.dragTo(card, d.page.locator('#done .card').first())
    await d.hold(1500)
  }
})

const poster: Scene = {
  id: 'poster',
  title: 'Halfmoon',
  setup: open('poster.html', 'canvas'),
  async run(d) {
    // One mouse move a frame: moveTo() has a longest time for a short distance, and this drag is meant to be watched.
    const slow = async (name: string, from: number, to: number, ms: number) => {
      const track = await d.track(d.slider(name)).boundingBox()
      if (!track) throw new Error(`no ${name} slider`)
      const y = track.y + track.height / 2
      const steps = Math.round(ms * 0.06)
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const x = track.x + track.width * (from + (to - from) * t * t * (3 - 2 * t))
        Object.assign(d, { x, y }) // the drawn cursor follows the mouse
        await d.page.mouse.move(x, y)
        await d.hold(1000 / 60)
      }
    }
    d.caption('drag a slider')
    await d.focus(d.slider('rings'), 'detail')
    await d.hover(d.slider('rings'))
    await d.page.mouse.down()
    d.wide()
    await slow('rings', 0.06, 0.6, 2100)
    await d.page.mouse.up()
    d.caption('every shape follows')
    await d.hover(d.slider('scale'))
    await d.page.mouse.down()
    await slow('scale', 0, 0.95, 2400)
    await d.page.mouse.up()
    await d.hold(900)
  }
}

const scoop: Scene = {
  id: 'scoop',
  title: 'Scoop',
  setup: open('scoop.html', '.w svg'),
  async run(d) {
    const { width: w, height: h } = d.viewport
    d.caption('swipe to choose')
    await d.moveTo(w * 0.84, h * 0.5, 200)
    for (let i = 0; i < 3; i++) {
      await d.page.mouse.down()
      await d.moveTo(w * 0.2, h * 0.47, 420)
      await d.page.mouse.up()
      await d.hold(520)
      if (i < 2) await d.moveTo(w * 0.84, h * 0.5, 300)
    }
    d.caption('tap to add')
    const add = d.page.getByRole('button')
    await d.click(add)
    await d.hold(250)
    await d.click(add)
    await d.hold(1100)
  }
}

const keys: Scene = {
  id: 'keys',
  title: 'Nightdesk',
  setup: open('keys.html', '.r'),
  async run(d) {
    await d.hold(200)
    for (const key of ['j', 'j', 'x', 'j', 'x']) await d.key(key, { show: key.toUpperCase() })
    await d.key('Meta+K')
    await d.hold(250)
    await d.type(d.page.locator('input'), 'close all', { delay: 55, click: false })
    await d.key('Enter')
    await d.hold(2300)
  }
}

const csv: Scene = {
  id: 'csv',
  title: 'Long Run',
  setup: open('csv.html', '.z'),
  async run(d) {
    d.caption('drop a file')
    await d.dropFiles(d.page.locator('.z'), fileURLToPath(new URL('./app/runs-2026.csv', import.meta.url)), { ms: 900 })
    d.caption('the chart builds itself')
    await d.until(async () => (await d.page.locator('[data-done]').count()) > 0, 'no chart')
    await d.hold(1500)
  }
}

const ticket: Scene = {
  id: 'ticket',
  title: 'Row M',
  setup: open('ticket.html', '.seats i'),
  async run(d) {
    d.caption('zoom in on the price')
    await d.hold(700)
    await d.frame(['.sw', '.p'], { pad: 40, max: 3 })
    await d.click(d.page.getByRole('switch'))
    await d.annotate(d.page.locator('.p'), 'updates before you pay', { at: { x: -16, y: 16 }, edge: 'left' })
    await d.hold(1900)
    await d.annotate()
    d.wide()
    await d.hold(1500)
  }
}

/** The Shortlist example's comparison, with smaller windows so its text reads at the size of a web page. */
export const shortlist = { url: '' } // its own server: the config fills this in
const original = shortlistScenes.find(s => s.id === 'duplicates') as ComparisonScene
const duplicates = (id: string, width: number, height: number): ComparisonScene => ({
  ...original,
  id,
  panel: { width, height },
  cursor: { x: 400, y: 250 },
  before: { ...original.before, setup: page => original.before.setup(page, shortlist.url) },
  after: { ...original.after, setup: page => original.after.setup(page, shortlist.url) }
})

export const scenes: (Scene | ComparisonScene)[] = [
  release('old'),
  release('new'),
  poster,
  scoop,
  duplicates('duplicates', 540, 470),
  duplicates('duplicates-square', 480, 640),
  keys,
  csv,
  ticket
]
