import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from 'playwright'
import { defineConfig, type Director } from '../../src/index.ts'

/** Opens one version (`before` or `after`) of a UI on the comparison page. */
const version = (ui: string, v: string) => async (page: Page, baseUrl: string) => {
  await page.goto(`${baseUrl}compare?v=${v}#${ui}`)
  await page.mouse.move(0, 0)
}

/** The smallest useful scene: type, drag a structural slider end to end, pick an option, end on motion. */
export default defineConfig({
  async server() {
    const page = (name: string) => readFileSync(new URL(name, import.meta.url))
    const server = createServer((req, res) =>
      res
        .writeHead(200, { 'content-type': 'text/html' })
        .end(page(req.url?.startsWith('/compare') ? './compare.html' : './index.html'))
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
        await d.focus(word, 1.8) // cause: push in on the field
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
          await d.focus(rings, 2.2)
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
