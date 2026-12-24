import { fileURLToPath } from 'node:url'
import { defineConfig, serveFolder } from '../src/index.ts'

/** The benchmark page filmed by evertake: the page alone, pixel for pixel, 1920x1080. */
export default defineConfig({
  server: () => serveFolder(fileURLToPath(new URL('.', import.meta.url))),
  styles: { default: { viewport: { width: 1920, height: 1080 }, width: 1920, frame: 'none' } },
  cursor: { style: 'dot', size: 'small' },
  scenes: [
    {
      id: 'motion',
      title: 'Motion',
      cursor: { x: 1900, y: 5 },
      setup: async (page, baseUrl) => void (await page.goto(`${baseUrl}page.html`)),
      async run(d) {
        await d.hold(500)
        await d.page.evaluate(() => (window as unknown as { start: () => void }).start())
        await d.hold(11_000)
      },
    },
  ],
})
