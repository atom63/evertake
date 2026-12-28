/**
 * serve(): start the app with its own dev command and wait until it answers, for `server` in demo.config.ts.
 * For frameworks without a programmatic server API (Next.js, Astro, Remix, a Rails app), or when the dev
 * command does more than start a server.
 */
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import type { RunningServer } from './config.ts'

export interface ServeOptions {
  /** How long to wait for the URL to answer, in seconds. Default 90. */
  timeout?: number
  /** Working directory for the command. Default the current one. */
  cwd?: string
  /** Extra environment for the command (BROWSER=none is always set, so no tab opens). */
  env?: Record<string, string>
}

/** The first local address in a dev command's output, with its colour codes taken out. */
export function urlIn(output: string): string | undefined {
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '')
  const found = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+[^\s'"`),]*(?=[\s'"`),])/.exec(plain)?.[0]
  return found?.replace(/0\.0\.0\.0|\[::\]/, 'localhost').replace(/\.$/, '')
}

/**
 * Run `command` in a shell, wait until `url` answers (any HTTP status), and return it with a `close` that
 * stops the command and everything it started. Without a `url`, it is the first local address the command prints.
 *
 *   server: () => serve('npm run dev', 'http://localhost:3000')
 *   server: () => serve('npm run dev')
 */
export async function serve(
  command: string,
  url?: string,
  options: ServeOptions = {}
): Promise<RunningServer> {
  const timeout = (options.timeout ?? 90) * 1000
  // Something already there (a dev server left running) would be recorded instead of this command's.
  if (url && (await answers(url)))
    throw new Error(
      `${url} already answers before \`${command}\` started. Stop that server, or set server: '${url}' to record it.`
    )
  const child = spawn(command, {
    shell: true,
    cwd: options.cwd,
    // A process group of its own, so close() stops the dev server's children too.
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, BROWSER: 'none', ...options.env },
  })
  let output = ''
  const keep = (chunk: Buffer) => {
    output = (output + chunk.toString()).slice(-4000)
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  let exited: number | null = null
  child.on('exit', (code) => {
    exited = code ?? 1
  })

  const stop = () => {
    if (exited !== null || child.pid === undefined) return
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'])
      else process.kill(-child.pid, 'SIGTERM')
    } catch {
      // already gone
    }
  }
  // Its own process group does not get the terminal's Ctrl-C, so pass it on, and stop it on any exit.
  const onSignal = (signal: NodeJS.Signals) => {
    stop()
    process.exit(signal === 'SIGINT' ? 130 : 143)
  }
  process.on('exit', stop)
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  const close = async () => {
    stop()
    process.off('exit', stop)
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
  }

  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (exited !== null)
      throw new Error(`\`${command}\` exited with ${exited} before ${url ?? 'its address'} answered:\n${output}`)
    const at = url ?? urlIn(output)
    if (at && (await answers(at))) return { url: at, close }
    await new Promise((done) => setTimeout(done, 500))
  }
  await close()
  throw new Error(
    url || urlIn(output)
      ? `${url ?? urlIn(output)} did not answer within ${timeout / 1000} s of \`${command}\`:\n${output}`
      : `\`${command}\` printed no local address within ${timeout / 1000} s; give serve() the URL as its second argument:\n${output}`
  )
}

async function answers(url: string): Promise<boolean> {
  try {
    await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) })
    return true
  } catch {
    return false
  }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
}

/**
 * Serve a folder of plain files, for a page with no dev server: `index.html` beside its scripts, or a built app.
 *
 *   server: () => serveFolder('.')
 */
export async function serveFolder(folder: string): Promise<RunningServer> {
  const root = resolve(folder)
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
      const file = resolve(join(root, path.endsWith('/') ? `${path}index.html` : path))
      if (file !== root && !file.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error('outside the folder')
      const body = await readFile(file)
      const type = { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' }
      // A browser can seek in a video only if it can ask for a part of the file.
      const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '') ?? []
      if (from !== undefined && Number(from) < body.length) {
        const part = body.subarray(Number(from), to ? Number(to) + 1 : undefined)
        response.writeHead(206, { ...type, 'content-range': `bytes ${from}-${Number(from) + part.length - 1}/${body.length}` })
        response.end(part)
      } else response.writeHead(200, { ...type, 'accept-ranges': 'bytes' }).end(body)
    } catch {
      response.writeHead(404).end('not found')
    }
  })
  await new Promise<void>((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error(`could not serve ${root}`)
  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: async () => {
      server.closeAllConnections()
      server.close()
    },
  }
}
