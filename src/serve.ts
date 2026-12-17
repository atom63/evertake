/**
 * serve(): start the app with its own dev command and wait until it answers, for `server` in demo.config.ts.
 * For frameworks without a programmatic server API (Next.js, Astro, Remix, a Rails app), or when the dev
 * command does more than start a server.
 */
import { spawn } from 'node:child_process'
import type { RunningServer } from './config.ts'

export interface ServeOptions {
  /** How long to wait for the URL to answer, in seconds. Default 90. */
  timeout?: number
  /** Working directory for the command. Default the current one. */
  cwd?: string
  /** Extra environment for the command (BROWSER=none is always set, so no tab opens). */
  env?: Record<string, string>
}

/**
 * Run `command` in a shell, wait until `url` answers (any HTTP status), and return it with a `close` that
 * stops the command and everything it started.
 *
 *   server: () => serve('npm run dev', 'http://localhost:3000')
 */
export async function serve(
  command: string,
  url: string,
  options: ServeOptions = {}
): Promise<RunningServer> {
  const timeout = (options.timeout ?? 90) * 1000
  // Something already there (a dev server left running) would be recorded instead of this command's.
  if (await answers(url))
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
      throw new Error(`\`${command}\` exited with ${exited} before ${url} answered:\n${output}`)
    if (await answers(url)) return { url, close }
    await new Promise((done) => setTimeout(done, 500))
  }
  await close()
  throw new Error(`${url} did not answer within ${timeout / 1000} s of \`${command}\`:\n${output}`)
}

async function answers(url: string): Promise<boolean> {
  try {
    await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) })
    return true
  } catch {
    return false
  }
}
