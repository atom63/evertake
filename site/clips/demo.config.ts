import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname } from 'node:path'
import { start as startShortlist } from '../../examples/shortlist/server.mjs'
import { defineConfig } from '../../src/index.ts'
import { scenes, shortlist } from './scenes.ts'

const TYPES: Record<string, string> = { '.html': 'text/html', '.csv': 'text/csv', '.woff2': 'font/woff2' }

/** The small apps in app/, with the repository's fonts at /f/, and the Shortlist example next to them. */
async function server() {
  const other = await startShortlist()
  shortlist.url = other.url
  const http = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname
    const file = new URL(path.startsWith('/f/') ? `../../fonts/${path.slice(3)}` : `./app${path}`, import.meta.url)
    if (!existsSync(file) || path === '/') return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/plain' }).end(readFileSync(file))
  })
  await new Promise<void>(done => http.listen(0, '127.0.0.1', done))
  const close = async () => {
    http.close()
    await other.close()
  }
  return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/`, close }
}

export default defineConfig({
  scenes,
  server,
  context: { colorScheme: 'light' },
  sceneFiles: ['scenes.ts'],
  ui: { sliderTrack: slider => slider.locator('xpath=ancestor::*[contains(@class,"track")][1]') }
})
