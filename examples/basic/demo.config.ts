import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright'
import { defineConfig, type Director } from '../../src/index.ts'

/** Opens one version (`before` or `after`) of a UI on the comparison page. */
const version = (ui: string, v: string) => async (page: Page, baseUrl: string) => {
  await page.goto(`${baseUrl}compare?v=${v}#${ui}`)
  await page.mouse.move(0, 0)
}

const openBoard = async (page: Page, baseUrl: string) => {
  await page.goto(`${baseUrl}board`)
}

/** Fails the scene when the page did not do what the video is meant to show. */
const expectText = async (d: Director, selector: string, want: string) => {
  const got = await d.page.locator(selector).innerText()
  if (!got.includes(want)) throw new Error(`${selector} should have "${want}", has "${got}"`)
}

/** The smallest useful scene: type, drag a structural slider end to end, pick an option, end on motion. */
export default defineConfig({
  async server() {
    const page = (name: string) => readFileSync(new URL(name, import.meta.url))
    const server = createServer((req, res) =>
      res
        .writeHead(200, { 'content-type': 'text/html' })
        .end(page(`./${/^\/(compare|board|pages)/.exec(req.url ?? '')?.[1] ?? 'index'}.html`))
    )
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    const { port } = server.address() as AddressInfo
    return { url: `http://127.0.0.1:${port}/`, close: () => void server.close() }
  },
  sceneFiles: ['demo.config.ts'],
  scenes: [
    {
      id: 'rings',
      title: 'Rings',
      async setup(page, baseUrl) {
        await page.goto(baseUrl)
        await page.waitForSelector('canvas')
        await page.mouse.move(0, 0)
      },
      async run(d: Director) {
        d.caption('Type a word')
        await d.hold(500)
        const word = d.page.locator('#word')
        await d.focus(word) // cause: push in on the field
        await d.type(word, 'loop', 140)
        await d.frame(['canvas', { at: 'aside', axis: 'x' }]) // effect: control and picture in one shot
        await d.hold(600)
        d.caption('Drag the rings', 'rings  6 → 20')
        await d.drag(d.slider('Rings'), [1, 0.15, 0.8], { msPerStop: 900 }) // the structural axis, end to end
        await d.hold(500)
        d.caption('Play it')
        await d.click(d.page.getByRole('button', { name: 'Play' }))
        d.wide()
        await d.hold(2500) // end on motion
      },
      styles: {
        async spec(d: Director) {
          d.caption('Rings', 'one word · drawn round and round')
          await d.hold(2500) // long enough to read the card
          d.caption('More rings', 'rings  6 → 20')
          const rings = d.slider('Rings')
          await d.focus(rings, 'detail')
          await d.mark(rings, 'rings  6 → 20')
          await d.drag(rings, [0.85], { msPerStop: 1000 })
          await d.unmark()
          await d.frame(['canvas', { at: 'aside', axis: 'x' }])
          await d.hold(700)
          d.caption('Play', 'phase  0 → 2π')
          await d.click(d.page.getByRole('button', { name: 'Play' }))
          await d.hold(2200)
        },
      },
    },
    {
      // Things in hand: a card to another column (native drag and drop), a row up its list (pointer events) and a
      // file from the desktop onto a card.
      id: 'board',
      title: 'Drag and drop',
      setup: openBoard,
      cursor: { x: 520, y: 560 },
      async run(d: Director) {
        const card = (name: string) => d.page.locator('.card', { hasText: name })
        const row = (name: string) => d.page.locator('.row', { hasText: name })
        d.caption('Drag a card to another column')
        await d.hold(400)
        await d.frame(['#todo', '#doing'])
        await d.dragTo(card('Record the demo'), card('Faster search'), { ay: 0.2 })
        await expectText(d, '#doing', 'Record the demo')
        await d.hold(700)
        d.caption('Drop a file on it')
        await d.dropFiles(card('Record the demo'), fileURLToPath(new URL('./poster.svg', import.meta.url)))
        await d.until(() => card('Record the demo').locator('.file').isVisible(), 'the file did not land')
        await d.hold(900)
        d.caption('Sort a list')
        await d.frame(['.row >> nth=0', '.row >> nth=3'], 'close')
        await d.dragTo(row('Tag the release'), row('Reply to issues'))
        await d.hold(1300)
        await expectText(d, '.row >> nth=0', 'Tag the release')
      },
    },
    {
      id: 'palette',
      title: 'Keyboard shortcuts',
      setup: openBoard,
      cursor: { x: 960, y: 560 },
      async run(d: Director) {
        d.caption('Run a command from the keyboard')
        await d.hold(700)
        await d.key('ControlOrMeta+K', { show: 'Meta+K' })
        const command = d.page.getByLabel('Command', { exact: true })
        await d.focus(command)
        await d.hold(900)
        await d.type(command, 'move', { click: false })
        await d.hold(300)
        await d.key('ArrowDown')
        await d.key('ArrowDown')
        await d.hold(300)
        d.wide()
        await d.key('Enter')
        await d.hold(1600)
        await expectText(d, '#doing', 'Write the changelog')
      },
    },
    {
      // A native select, a form that loads another page, a toast on a timer and a canvas that a wheel would pan.
      id: 'pages',
      title: 'From page to page',
      setup: async (page: Page, baseUrl: string) => void (await page.goto(`${baseUrl}pages`)),
      async run(d: Director) {
        await d.frame(['form'])
        await d.select(d.page.getByLabel('Size'), 'l')
        await d.hold(400)
        await d.click(d.page.getByRole('button', { name: 'Order' }))
        await d.frame(['.toast'], 'close')
        await expectText(d, '.toast', 'Ordered: l')
        d.wide()
        await d.click(d.page.locator('canvas'))
        await d.hold(1600)
        const seen = await d.page.evaluate(
          () => (window as unknown as { seen: { panned: number; ratios: number[]; toastFor: number } }).seen
        )
        if (seen.panned) throw new Error('a click on a canvas already in view wheeled it')
        if (seen.ratios.length !== 1) throw new Error(`the pixel ratio changed while filming: ${seen.ratios.join(', ')}`)
        if (Math.abs(seen.toastFor - 1200) > 20) throw new Error(`a 1.2 s toast was up for ${seen.toastFor} ms of page time`)
      },
    },
    {
      // Together: one drag, two outcomes at the same moment.
      id: 'divider',
      title: 'Divider drag (comparison)',
      headline: "Don't let a drag select your page",
      panel: { width: 640, height: 400 },
      before: {
        label: 'The drag selects the page',
        verdict: 'bad',
        setup: version('split', 'before'),
        code: '.handle {\n  cursor: col-resize;\n}',
      },
      after: {
        label: 'The drag only drags',
        verdict: 'good',
        setup: version('split', 'after'),
        code: '.handle {\n  cursor: col-resize;\n+ user-select: none;\n+ touch-action: none;\n}',
      },
      async run(d: Director) {
        await d.hold(400)
        await d.hover(d.page.getByRole('separator'))
        await d.page.mouse.down()
        await d.moveTo(140, 200, 700) // past the minimum width, over the notes
        await d.moveTo(40, 230, 600)
        await d.hold(500)
        await d.moveTo(420, 210, 900) // and back across the article
        await d.page.mouse.up()
        await d.hold(800)
      },
    },
    {
      // Sequential: the same click, first on before, then on after.
      id: 'details',
      title: 'Details card (comparison)',
      headline: '/ease-ui the details card jumps open',
      headlineStyle: 'prompt',
      mode: 'sequential',
      panel: { width: 480, height: 360 },
      before: { setup: version('expand', 'before') },
      after: { setup: version('expand', 'after') },
      captions: {
        before: 'Before: the card jumps open',
        after: 'After: it eases open',
        end: { title: 'Same click', detail: 'height  eased' },
      },
      async run(d: Director) {
        await d.hold(300)
        const details = d.page.getByRole('button', { name: 'Details' })
        await d.click(details)
        await d.hold(900)
        await d.click(details)
        await d.hold(700)
        await d.click(details)
        await d.hold(900)
      },
    },
  ],
})
