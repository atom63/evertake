// Serves dist/ with the headers from vercel.json, so what they block shows here first. `node serve.mjs [port]`
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = fileURLToPath(new URL('./dist/', import.meta.url))
const { headers } = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'))
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain',
  '.xml': 'application/xml'
}

export function serve(port = 0) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    for (const rule of headers)
      if (new RegExp(`^${rule.source}$`).test(path))
        for (const { key, value } of rule.headers) res.setHeader(key, value)
    let file = path.endsWith('/') ? path + 'index.html' : path
    const found = !file.includes('..') && existsSync(DIST + file) && statSync(DIST + file).isFile()
    if (!found) file = '/404.html'
    const body = readFileSync(DIST + file)
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
    // Safari and seeking need byte ranges
    const range = found && /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    // without the length, Firefox can't play a video that the page fetched before
    const whole = { 'accept-ranges': 'bytes', 'content-length': body.length }
    if (!range) return void res.writeHead(found ? 200 : 404, whole).end(body)
    const from = Number(range[1])
    const to = range[2] ? Number(range[2]) : body.length - 1
    res.writeHead(206, { 'content-range': `bytes ${from}-${to}/${body.length}` }).end(body.subarray(from, to + 1))
  })
  return new Promise(done =>
    server.listen(port, '127.0.0.1', () =>
      done({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })
    )
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await serve(Number(process.argv[2] ?? 4173))).url)
