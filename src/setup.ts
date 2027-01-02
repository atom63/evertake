/**
 * Setting up a project and checking a machine: what `evertake init` and `evertake doctor` run, and the
 * Chromium launch that installs the browser on first use.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Browser } from 'playwright'

export type PackageManager = 'pnpm' | 'yarn' | 'bun' | 'npm'

const LOCKFILES: [string, PackageManager][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
]

/** The package manager a project uses, from the nearest lockfile, then the `npx` or `pnpm dlx` that ran us. */
export function packageManagerOf(dir: string): PackageManager {
  for (let at = resolve(dir); ; at = dirname(at)) {
    for (const [file, manager] of LOCKFILES) if (existsSync(join(at, file))) return manager
    if (dirname(at) === at) break
  }
  const agent = process.env.npm_config_user_agent ?? ''
  for (const manager of ['pnpm', 'yarn', 'bun'] as const) if (agent.startsWith(manager)) return manager
  return 'npm'
}

/**
 * The command that adds dev dependencies with that manager, at exact versions so re-records are reproducible
 * (pnpm adds -w at a workspace root).
 */
export function addDevCommand(manager: PackageManager, packages: string[], dir: string): string[] {
  const add = {
    pnpm: ['add', '-D', '-E', ...(existsSync(join(dir, 'pnpm-workspace.yaml')) ? ['-w'] : [])],
    yarn: ['add', '-D', '-E'],
    bun: ['add', '-d', '--exact'],
    npm: ['install', '-D', '-E'],
  }[manager]
  return [manager, ...add, ...packages]
}

export interface PackageJson {
  name?: string
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

export function readPackageJson(dir: string): PackageJson | undefined {
  const file = join(dir, 'package.json')
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as PackageJson) : undefined
}

/** Add a script to package.json when it has none of that name, keeping the file's indentation. */
export function addScript(dir: string, name: string, command: string): boolean {
  const file = join(dir, 'package.json')
  const text = readFileSync(file, 'utf8')
  const pkg = JSON.parse(text) as PackageJson
  if (pkg.scripts?.[name]) return false
  pkg.scripts = { ...pkg.scripts, [name]: command }
  const indent = /^(\s+)"/m.exec(text)?.[1] ?? '  '
  writeFileSync(file, `${JSON.stringify(pkg, null, indent)}\n`)
  return true
}

/** Add a line to .gitignore when it is not there yet. */
export function ignore(dir: string, line: string): boolean {
  const file = join(dir, '.gitignore')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const bare = (entry: string) => entry.trim().replace(/^\/|\/$/g, '')
  if (text.split(/\r?\n/).some((existing) => bare(existing) === bare(line))) return false
  writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`)
  return true
}

export interface AppGuess {
  /** What init found, for the message. */
  name: string
  /** The `server` line of demo.config.ts, or undefined for the Vite template. */
  server?: string
}

const DEV_PORTS: [string, string, number][] = [
  ['next', 'Next.js', 3000],
  ['nuxt', 'Nuxt', 3000],
  ['astro', 'Astro', 4321],
  ['@angular/cli', 'Angular', 4200],
  ['gatsby', 'Gatsby', 8000],
  ['react-scripts', 'Create React App', 3000],
  ['@vue/cli-service', 'Vue CLI', 8080],
]

/** Which app this is and how demo.config.ts should start it. `page`: the folder has an index.html. */
export function guessApp(pkg: PackageJson | undefined, manager: PackageManager, page = false): AppGuess {
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies }
  const run = (script: string) => (manager === 'npm' ? `npm run ${script}` : `${manager} ${script}`)
  const script = pkg?.scripts?.dev ? 'dev' : pkg?.scripts?.start ? 'start' : undefined
  for (const [dep, name, port] of DEV_PORTS) {
    if (deps[dep] && script)
      return { name, server: `server: () => serve('${run(script)}', 'http://localhost:${port}'),` }
  }
  if (deps.vite) return { name: 'Vite' }
  if (script)
    return {
      name: `the "${script}" script`,
      server: `server: () => serve('${run(script)}'), // records the first local URL it prints`,
    }
  if (page) return { name: 'a plain index.html', server: `server: () => serveFolder('.'),` }
  return { name: 'no dev server', server: `server: 'http://localhost:3000', // your app's URL` }
}

/** demo.config.ts for an app that serve() starts with its own dev command. */
export function configWithServer(server: string): string {
  const helper = /\b(serve\w*)\(/.exec(server)?.[1]
  return `import { defineConfig${helper ? `, ${helper}` : ''} } from 'evertake'
import { scenes } from './demo/scenes'

export default defineConfig({
  scenes,
  // The app to record, started once per run. Or a URL that is already running: server: 'http://localhost:3000'
  ${server}
  // The finished look: 'daylight' (default), 'paper-dark' for a dark UI, or another (npx evertake looks), in your brand colour.
  //   look: { name: 'daylight', accent: '#5b5bd6' },
  // How the camera moves: 'steady' (default), 'glide', 'snap', 'follow' or 'still'.
  //   movement: 'glide',
  // The token your UI animates with, over the movement's curve and length, so videos and product move alike:
  //   motion: MOTION.camera,   // { ease: CurveToken, seconds: number }
  // Scanned by verifyMotion for zooms and camera timing by hand:
  sceneFiles: ['demo/scenes.ts'],
})
`
}

// ---------- the machine ----------

export function ffmpegStatus(): { ok: boolean; detail: string } {
  try {
    const version = execFileSync('ffmpeg', ['-hide_banner', '-version'], { encoding: 'utf8' })
    const encoders = execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' })
    const first = version.split('\n')[0] ?? 'ffmpeg'
    if (!/\blibx264\b/.test(encoders)) return { ok: false, detail: `${first}, but without libx264` }
    return { ok: true, detail: first }
  } catch {
    return { ok: false, detail: 'not on PATH' }
  }
}

/** The command that installs ffmpeg here, for the message (evertake never installs system packages). */
export function ffmpegInstallHint(): string {
  if (process.platform === 'darwin') return 'brew install ffmpeg'
  if (process.platform === 'win32') return 'winget install ffmpeg'
  if (existsSync('/etc/debian_version')) return 'sudo apt-get install -y ffmpeg'
  if (existsSync('/etc/fedora-release')) return 'sudo dnf install -y ffmpeg'
  if (existsSync('/etc/arch-release')) return 'sudo pacman -S ffmpeg'
  return 'install ffmpeg with your package manager (https://ffmpeg.org/download.html)'
}

/** Playwright's command line, for the Playwright a file sees: a project's own by default, so browsers match it. */
function playwrightCli(dir: string, from = join(resolve(dir), 'package.json')): string | undefined {
  try {
    return join(dirname(createRequire(from).resolve('playwright/package.json')), 'cli.js')
  } catch {
    return undefined
  }
}

/**
 * A Chromium already on this machine in Playwright's browser folder (`PLAYWRIGHT_BROWSERS_PATH`), whatever its
 * revision: a cloud container often has one, and no way to download the one this Playwright asks for.
 */
function installedChromium(env: Record<string, string | undefined> = process.env): string | undefined {
  const root = env.PLAYWRIGHT_BROWSERS_PATH
  if (!root || !existsSync(root)) return undefined
  const revisions = readdirSync(root)
    .filter(name => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
  const binaries = revisions.flatMap(name =>
    [
      'chrome-linux64/chrome',
      'chrome-linux/chrome',
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      'chrome-win64/chrome.exe',
      'chrome-win/chrome.exe',
    ].map(path => join(root, name, path))
  )
  return binaries.find(path => existsSync(path))
}

export async function chromiumStatus(dir: string): Promise<{ ok: boolean; detail: string }> {
  if (process.env.CHROMIUM_PATH)
    return existsSync(process.env.CHROMIUM_PATH)
      ? { ok: true, detail: `CHROMIUM_PATH ${process.env.CHROMIUM_PATH}` }
      : { ok: false, detail: `CHROMIUM_PATH ${process.env.CHROMIUM_PATH} does not exist` }
  if (!playwrightCli(dir)) return { ok: false, detail: 'playwright is not installed in this project' }
  try {
    // The project's Playwright, not the one next to this file (under npx they differ).
    const require = createRequire(join(resolve(dir), 'package.json'))
    const loaded = (await import(pathToFileURL(require.resolve('playwright')).href)) as
      | typeof import('playwright')
      | { default: typeof import('playwright') }
    // Playwright is CommonJS: its exports sit on `default` when Node cannot name them.
    const { chromium } = 'default' in loaded ? loaded.default : loaded
    const path = chromium.executablePath()
    if (existsSync(path)) return { ok: true, detail: path }
    const other = installedChromium()
    return other ? { ok: true, detail: `${other} (already on this machine)` } : { ok: false, detail: 'not downloaded yet' }
  } catch (error) {
    return { ok: false, detail: String(error) }
  }
}

const OWN_CHROMIUM = 'If this machine has a Chrome or Chromium, set CHROMIUM_PATH to its executable'

/** Download Playwright's Chromium with the project's Playwright (or the given CLI). Returns whether it worked. */
export function installChromium(dir: string, cli = playwrightCli(dir)): boolean {
  if (!cli) return false
  console.log('… downloading Chromium for Playwright (once per machine)')
  const ok = spawnSync(process.execPath, [cli, 'install', 'chromium'], { stdio: 'inherit' }).status === 0
  if (!ok) console.error(`✗ Chromium did not download. ${OWN_CHROMIUM}`)
  return ok
}

/**
 * How evertake launches Chromium: the full browser in new headless mode (`channel: 'chromium'`), not the headless
 * shell, which hangs on its first screenshot on some Macs (Apple M4, Playwright 1.66), and without the GPU, so the
 * same page at the same moment is the same bytes on every run. On the M4 with only GPU rasterization and GPU 2D
 * canvas off, a push-in's frames still came out differently from run to run whenever the machine was busy (edge
 * anti-aliasing from GPU compositing); software rendering costs about 20% more per screenshot there. `CHROMIUM_PATH`
 * picks the binary. `realTime` keeps the page's own frame rate, for `clock: 'slowmo'`, and for view transitions: without
 * the limit Chromium draws no more frames once one runs. `gpu` draws with the GPU after
 * all (Metal on a Mac), for a WebGL page that takes seconds a frame without it.
 */
export function launchOptions(env: Record<string, string | undefined> = process.env, realTime = false, gpu = false) {
  return {
    channel: 'chromium',
    executablePath: env.CHROMIUM_PATH || undefined,
    // Partial raster patches an old tile, so a frame's edges depended on the frames before it.
    // A screenshot waits for the browser's next two frames: 33 ms of nothing at 60 Hz.
    // WebGL needs a GPU or this: Chromium no longer draws it in software unasked, and older Playwrights don't ask.
    args: [
      ...(!gpu ? ['--disable-gpu'] : process.platform === 'darwin' ? ['--use-angle=metal'] : []),
      '--enable-unsafe-swiftshader',
      '--disable-partial-raster',
      ...(realTime ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync']),
    ],
  }
}

/**
 * Launch Chromium. When Playwright's browser has not been downloaded yet, download it once and try again,
 * so the first `evertake` on a new machine just works.
 */
export async function launchChromium(realTime = false, gpu = false): Promise<Browser> {
  const { chromium } = await import('playwright')
  const own = chromium.executablePath()
  const found = process.env.CHROMIUM_PATH || existsSync(own) ? undefined : installedChromium()
  const launch = () => chromium.launch(launchOptions(found ? { ...process.env, CHROMIUM_PATH: found } : process.env, realTime, gpu))
  try {
    return await launch()
  } catch (error) {
    const missing = /Executable doesn't exist|playwright install(?!-deps)/i.test(String(error))
    // The Playwright this file imported, so the browser downloaded is the revision it launches.
    const cli = playwrightCli('.', import.meta.url)
    if (!missing || process.env.CHROMIUM_PATH || !installChromium(process.cwd(), cli)) throw error
    try {
      return await launch()
    } catch (again) {
      if (process.platform === 'linux')
        console.error('Chromium may need system libraries: npx playwright install --with-deps chromium')
      throw again
    }
  }
}

export interface Check {
  name: string
  ok: boolean
  detail: string
  fix: string
}

/** What `evertake doctor` prints: everything a recording needs, with the fix for each gap. */
export async function doctor(dir: string, configFile: string): Promise<Check[]> {
  const [major] = process.versions.node.split('.').map(Number)
  const ffmpeg = ffmpegStatus()
  const chromium = await chromiumStatus(dir)
  const manager = packageManagerOf(dir)
  const pkg = readPackageJson(dir)
  const hasPlaywright = Boolean(playwrightCli(dir))
  const check = (name: string, ok: boolean, detail: string, fix: string): Check => ({ name, ok, detail, fix })
  return [
    check('Node', (major ?? 0) >= 20, process.versions.node, 'evertake needs Node 20 or newer'),
    check('ffmpeg', ffmpeg.ok, ffmpeg.detail, ffmpegInstallHint()),
    check(
      'playwright',
      hasPlaywright,
      hasPlaywright ? 'installed' : 'missing',
      addDevCommand(manager, ['playwright'], dir).join(' ')
    ),
    check(
      'Chromium',
      chromium.ok,
      chromium.detail,
      `npx playwright install chromium (evertake also does this on its first run). ${OWN_CHROMIUM}`
    ),
    check('config', existsSync(resolve(dir, configFile)), configFile, 'npx evertake init'),
    check('package.json', Boolean(pkg), pkg?.name ?? (pkg ? 'found' : 'missing'), `${manager} init`),
  ]
}
