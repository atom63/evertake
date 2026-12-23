/**
 * evertake: records the scenes of a project's `demo.config.ts` to MP4. SOP: SOP.md in this package.
 *
 *   evertake --list                      # scene ids (and which styles each has)
 *   evertake --draft <scene>             # about 10 s: a storyboard of the scene's beats and a list of what to fix,
 *                                        # to demos/draft/, while writing a scene
 *   evertake --preview <scene>           # fast 960 px pass to demos/preview/, to see it move
 *   evertake <scene…>                    # final videos, one MP4 + JPEG cover per scene
 *   evertake                             # every scene
 *   evertake --style spec <scene>        # another style (square, captioned beats, spec marks)
 *   evertake --style vertical            # 9:16 for Shorts and Reels (each scene's run on a phone-width page)
 *   evertake --gif                       # also write a GIF next to each video (720 px, 12 fps)
 *   evertake --click-sound               # a click sound on every mouse press (default: no audio)
 *   evertake --cursor touch              # the cursor: arrow (default), system, dot, touch
 *   evertake --cursor-size large         # small, medium (default), large, or a number: 2 is twice medium
 *   evertake --click ripple              # what a press shows: ring (default), ripple, ink, none
 *   evertake --movement glide            # how the camera moves: steady (default), glide, snap, follow, still
 *   evertake movements                   # the built-in movement styles, one line each
 *   evertake looks                       # the built-in looks, one line each
 *   evertake --look poster                # the finished look: aura (default), poster, blueprint, steps, night
 *   evertake --accent '#5b5bd6'          # the brand colour a look is built from
 *   evertake --page 800                  # the page's width in a look: narrower makes the app's UI larger
 *   evertake --frame browser             # the window around the page: studio (default), browser, bare, none
 *   evertake --reel <cmp…>               # comparison scenes, joined as chapters of one video
 *   evertake --publish <dir>             # also copy the MP4s and covers there
 *   evertake --reel                      # optional: also join this run's videos into reel.mp4
 *   evertake sheet <video.mp4> [out.jpg] # timestamped contact sheet of any video
 *   evertake init                        # set a project up: dev dependencies, demo.config.ts that starts
 *                                        # your app, a first scene, the agent skill, a PR workflow, Chromium
 *   evertake doctor                      # what this machine and project still need, with the fix for each
 *   evertake pr --head <manifest> [--base <manifest>] --out <dir>
 *                                        # a pull request's changed scenes side by side, GIFs and comment.md
 *
 * Flags: --config <file> (default demo.config.ts), --out <dir>, --skip-install (init: no installs), --manifest <file> (a JSON record of the run,
 * which `evertake pr` reads). `pr` also takes --media-url, --run-url, --sha and --base-note (why the base
 * could not be recorded) for the comment.
 * Env: CHROMIUM_PATH for a Chromium other than Playwright's own. Needs ffmpeg on PATH; Playwright's Chromium
 * is downloaded on the first run.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createJiti } from 'jiti'
import type { Browser } from 'playwright'
import { BUILT_IN_STYLES, type DemoConfig, type RunningServer } from './config.ts'
import { isComparison, recordComparison } from './compare.ts'
import { Director, SkipScene } from './director.ts'
import { type ClickEffect, type CursorOptions, cursorScript, type CursorSize, type CursorStyle } from './cursor.ts'
import { lookLayout, lookPage, resolveLook } from './look.ts'
import { DEFAULT_LOOK, LOOKS } from './looks/index.ts'
import { DEFAULT_MOVEMENT, MOVEMENTS, resolveMovement } from './movement.ts'
import { type FrameStyle, resolveFrame } from './frame.ts'
import { loadClickSound } from './sound.ts'
import { DRAFT_EVERY, draftProblems, PHONE_WIDTH } from './draft.ts'
import { makeSheet } from './sheet.ts'
import { makeGif, type ManifestScene, runPr } from './pr.ts'
import {
  addDevCommand,
  addScript,
  chromiumStatus,
  configWithServer,
  doctor,
  ffmpegInstallHint,
  ffmpegStatus,
  guessApp,
  ignore,
  installChromium,
  launchChromium,
  packageManagerOf,
  readPackageJson,
} from './setup.ts'

// What went wrong, without a stack trace that means nothing to the project. DEMO_DEBUG=1 shows it.
process.on('uncaughtException', error => {
  console.error(process.env.DEMO_DEBUG ? error : `✗ ${error instanceof Error ? error.message : error}`)
  process.exit(1)
})

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: 'string', default: 'demo.config.ts' },
    list: { type: 'boolean', default: false },
    draft: { type: 'boolean', default: false },
    preview: { type: 'boolean', default: false },
    reel: { type: 'boolean', default: false },
    style: { type: 'string', default: 'default' },
    out: { type: 'string' },
    publish: { type: 'string' },
    force: { type: 'boolean', default: false },
    'skip-install': { type: 'boolean', default: false },
    manifest: { type: 'string' },
    gif: { type: 'boolean', default: false },
    look: { type: 'string' },
    movement: { type: 'string' },
    accent: { type: 'string' },
    page: { type: 'string' },
    frame: { type: 'string' },
    cursor: { type: 'string' },
    'cursor-size': { type: 'string' },
    click: { type: 'string' },
    'click-sound': { type: 'boolean', default: false },
    head: { type: 'string' },
    base: { type: 'string' },
    'media-url': { type: 'string' },
    'run-url': { type: 'string' },
    sha: { type: 'string' },
    'base-note': { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (flags.help) {
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  console.log(
    /\/\*\*([\s\S]*?)\*\//
      .exec(source)?.[1]
      .replace(/^ \* ?/gm, '')
      .trim()
  )
  process.exit(0)
}

function hasFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

// ---------- init: set a project up ----------

if (positionals[0] === 'init') {
  const dir = process.cwd()
  const pkg = readPackageJson(dir)
  if (!pkg) throw new Error("no package.json here; run `evertake init` in your app's folder")
  const manager = packageManagerOf(dir)
  const app = guessApp(pkg, manager, existsSync(join(dir, 'index.html')))
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }

  // 1. evertake and playwright as dev dependencies, with the project's own package manager.
  const own = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version: string }
  const missing = [
    ...(deps.evertake ? [] : [own.version === '0.0.0' ? 'evertake' : `evertake@${own.version}`]),
    ...(deps.playwright ? [] : ['playwright']),
  ]
  if (missing.length && !flags['skip-install']) {
    const [command, ...args] = addDevCommand(manager, missing, dir)
    console.log(`… ${[command, ...args].join(' ')}`)
    if (spawnSync(command ?? 'npm', args, { stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0)
      throw new Error(`could not add ${missing.join(' and ')}; run the command above yourself`)
  }

  // 2. The files: a config that starts this app, a first scene, the agent skill and the PR workflow.
  const files: [string, string | (() => string)][] = [
    [
      resolve('demo.config.ts'),
      app.server
        ? () => configWithServer(app.server ?? '')
        : join(PACKAGE_ROOT, 'templates/demo.config.ts'),
    ],
    [resolve('demo/scenes.ts'), join(PACKAGE_ROOT, 'templates/scenes.ts')],
    [
      resolve('.claude/skills/record-ui-demo/SKILL.md'),
      join(PACKAGE_ROOT, 'skills/record-ui-demo/SKILL.md'),
    ],
    [resolve('.github/workflows/demos.yml'), join(PACKAGE_ROOT, 'templates/evertake.yml')],
  ]
  for (const [to, from] of files) {
    if (existsSync(to) && !flags.force) {
      console.log(`- ${to} exists, kept (--force to overwrite)`)
      continue
    }
    mkdirSync(dirname(to), { recursive: true })
    if (typeof from === 'string') copyFileSync(from, to)
    else writeFileSync(to, from())
    console.log(`✓ ${to}`)
  }
  console.log(`✓ demo.config.ts starts the app with ${app.server ? app.name : 'Vite'}`)
  if (addScript(dir, 'demo', 'evertake')) console.log('✓ package.json: "demo": "evertake"')
  if (ignore(dir, 'demos/')) console.log('✓ .gitignore: demos/')

  // 3. The machine: Chromium (downloaded here) and ffmpeg (only named; evertake installs no system packages).
  if (!flags['skip-install'] && !(await chromiumStatus(dir)).ok) installChromium(dir)
  const ffmpeg = ffmpegStatus()
  console.log(ffmpeg.ok ? `✓ ${ffmpeg.detail}` : `✗ ffmpeg ${ffmpeg.detail}: ${ffmpegInstallHint()}`)

  console.log(`\nNext: write your first scene in demo/scenes.ts (or ask your coding agent: the skill is in
.claude/skills), then \`${{ npm: 'npx', bun: 'bunx', pnpm: 'pnpm', yarn: 'yarn' }[manager]} evertake --draft\`. SOP: node_modules/evertake/SOP.md`)
  process.exit(0)
}

// ---------- doctor: what this machine and project still need ----------

if (positionals[0] === 'doctor') {
  const checks = await doctor(process.cwd(), flags.config)
  for (const check of checks)
    console.log(`${check.ok ? '✓' : '✗'} ${check.name}: ${check.detail}${check.ok ? '' : `\n    fix: ${check.fix}`}`)
  process.exit(checks.every((check) => check.ok) ? 0 : 1)
}

// ---------- looks: what --look can be ----------

if (positionals[0] === 'looks') {
  for (const [name, look] of Object.entries(LOOKS))
    console.log(`${name.padEnd(12)}${look.about}${name === DEFAULT_LOOK ? ' (default)' : ''}`)
  process.exit(0)
}

// ---------- movements: what --movement can be ----------

if (positionals[0] === 'movements') {
  for (const [name, movement] of Object.entries(MOVEMENTS))
    console.log(`${name.padEnd(12)}${movement.about}${name === DEFAULT_MOVEMENT ? ' (default)' : ''}`)
  process.exit(0)
}

// ---------- sheet: contact sheet of a video ----------

if (positionals[0] === 'sheet') {
  const video = positionals[1]
  if (!video) throw new Error('usage: evertake sheet <video.mp4> [out.jpg]')
  if (!existsSync(video)) throw new Error(`no video at ${video}; a scene that failed writes demos/<scene>.failed.png instead`)
  const out = positionals[2] ?? video.replace(/\.mp4$/, '.sheet.jpg')
  if (!hasFfmpeg()) throw new Error('ffmpeg is not on PATH')
  const browser = await launchChromium()
  await makeSheet(browser, video, out).finally(() => browser.close())
  console.log(`✓ ${out}`)
  process.exit(0)
}

// ---------- pr: compare a pull request's run with its base's ----------

if (positionals[0] === 'pr') {
  if (!flags.head || !flags.out)
    throw new Error('usage: evertake pr --head <manifest> [--base <manifest>] --out <dir>')
  if (!hasFfmpeg()) throw new Error('ffmpeg is not on PATH')
  const browser = await launchChromium()
  try {
    const rows = await runPr(browser, {
      head: resolve(flags.head),
      base: flags.base ? resolve(flags.base) : undefined,
      out: flags.out,
      mediaUrl: flags['media-url'],
      runUrl: flags['run-url'],
      sha: flags.sha,
      baseNote: flags['base-note'],
    })
    console.log(`✓ ${join(resolve(flags.out), 'comment.md')} (${rows.length} scenes)`)
  } finally {
    await browser.close()
  }
  process.exit(0)
}

// ---------- record ----------

const configPath = resolve(flags.config!)
if (!existsSync(configPath))
  throw new Error(`no ${basename(configPath)} here; run \`evertake init\` or pass --config`)
// The project's config and scenes are TypeScript; jiti loads them without a build step or a loader flag.
const jiti = createJiti(import.meta.url, { interopDefault: true, moduleCache: false })
const config = await jiti.import<DemoConfig>(configPath, { default: true })
const { scenes } = config
const styles = { ...BUILT_IN_STYLES, ...config.styles }
const styleName = flags.style!
const style = styles[styleName]
if (!style)
  throw new Error(`unknown style ${styleName}; pick from ${Object.keys(styles).join(', ')}`)
const scriptOf = (scene: DemoConfig['scenes'][number]) =>
  isComparison(scene)
    ? undefined
    : styleName === 'default'
      ? scene.run
      : (scene.styles?.[styleName] ?? (style.reusesRun ? scene.run : undefined))

if (flags.list) {
  for (const scene of scenes) {
    const extra = isComparison(scene)
      ? [`compare, ${scene.mode ?? 'together'}`]
      : Object.keys(scene.styles ?? {})
    console.log(
      `${scene.id.padEnd(22)} ${scene.title}${extra.length ? `  [${extra.join(', ')}]` : ''}`
    )
  }
  process.exit(0)
}

const ids = positionals
const unknown = ids.filter(id => !scenes.some(scene => scene.id === id))
// With --manifest (a pull request's base run), a scene this branch does not have yet is not an error.
if (unknown.length && flags.manifest)
  console.log(`- ${unknown.join(', ')}: not in this config, skipped`)
else if (unknown.length)
  throw new Error(
    `unknown scene ${unknown.join(', ')}; pick from ${scenes.map(scene => scene.id).join(', ')}`
  )
const chosen = ids.length ? scenes.filter(scene => ids.includes(scene.id)) : scenes
if (!hasFfmpeg()) throw new Error('ffmpeg is not on PATH')

if (flags.draft && config.clock === 'slowmo') throw new Error("--draft needs the stepped clock (clock: 'frames'); use --preview")
// Drafts and previews go to their own folders so they never overwrite a finished video.
const baseOut = resolve(flags.out ?? config.outDir ?? 'demos')
const outDir = flags.out || !(flags.draft || flags.preview) ? baseOut : join(baseOut, flags.draft ? 'draft' : 'preview')
// A folder for each output folder and style, so runs of the same scenes can go side by side.
const workRoot = resolve(
  config.workDir ?? 'node_modules/.cache/evertake',
  `${relative('.', outDir).replace(/[^\w-]+/g, '_')}-${styleName}`
)
mkdirSync(outDir, { recursive: true })
// The look: --look or --frame, else the style's, else the config's, else the default look. A frame at a nearer place
// than any look turns the look off.
const chosenLook = (() => {
  if (flags.look !== undefined && flags.frame !== undefined)
    throw new Error('--look and --frame: pass one, a frame takes the place of a look')
  for (const [name, at] of [['style', style], ['config', config]] as const)
    if (at.look !== undefined && at.frame !== undefined)
      throw new Error(`the ${name} sets look and frame: keep one, a frame takes the place of a look`)
  if (flags.frame !== undefined) return undefined
  const configured = [style, config].find(at => at.look !== undefined || at.frame !== undefined)
  if (flags.look === undefined && configured?.frame !== undefined) return undefined
  const own = configured?.look ?? DEFAULT_LOOK
  const options = typeof own === 'string' ? { name: own } : own
  return resolveLook(
    { ...options, name: flags.look ?? options.name, accent: flags.accent ?? options.accent, page: flags.page === undefined ? options.page : Number(flags.page) },
    { ...LOOKS, ...config.looks },
    style.format
  )
})()
if (flags.accent !== undefined && !chosenLook) throw new Error('--accent colours a look, and this run has a frame')
if (flags.page !== undefined && !(chosenLook && style.format))
  throw new Error('--page sets the page width in a look; with a frame, or a style that has no format, set the viewport')
/** The page: sized to fill the look's window when the style leaves that to the look. */
const viewport = chosenLook && style.format ? lookPage(chosenLook.look, style.format) : style.viewport
const every = flags.draft ? DRAFT_EVERY : 1
const quality = flags.preview || flags.draft
  ? {
      deviceScaleFactor: 1,
      // 960 px wide, or 540 for a portrait style, so a preview is never taller than 960 px.
      encode: {
        width: viewport.width / viewport.height < 0.8 ? 540 : 960,
        preset: 'veryfast',
        crf: 26,
      },
    }
  : { deviceScaleFactor: 2, encode: { width: style.width, preset: 'fast', crf: 17 } }
const captionPlace = config.captions?.place ?? style.captions ?? 'band'
const captionTheme =
  config.captions?.theme ?? (config.context?.colorScheme === 'light' ? 'light' : 'dark')
// The frame: --frame names the style over the config's and the style's (keeping their theme and background).
const configured = style.frame ?? config.frame ?? (chosenLook ? false : 'studio')
const frame =
  flags.frame === undefined
    ? configured
    : typeof configured === 'object' && configured
      ? { ...configured, style: flags.frame as FrameStyle }
      : (flags.frame as FrameStyle)
resolveFrame(frame) // fails early on an unknown name
// The cursor: the style's over the config's, over the two short names; --cursor, --cursor-size and
// --click set one axis each.
const asCursor = (value?: CursorStyle | CursorOptions) =>
  typeof value === 'string' ? { style: value } : (value ?? {})
const pointer: CursorOptions = {
  ...chosenLook?.look.cursor,
  ...(config.cursorColor ? { color: config.cursorColor } : {}),
  ...(config.cursorLabel ? { name: config.cursorLabel } : {}),
  ...asCursor(config.cursor),
  ...asCursor(style.cursor),
  ...(flags.cursor === undefined ? {} : { style: flags.cursor as CursorStyle }),
  ...(flags['cursor-size'] === undefined ? {} : { size: flags['cursor-size'] as CursorSize }),
  ...(flags.click === undefined ? {} : { click: flags.click as ClickEffect }),
}
cursorScript('ease', pointer) // fails early on an unknown name or a missing avatar
// The camera: --movement over the scene's, over the config's; the config's motion token sets the curve and length.
const movementOf = (scene?: { movement?: string }) =>
  resolveMovement(flags.movement ?? scene?.movement ?? config.movement, config.movements, config.motion)
movementOf() // fails early on an unknown name
for (const scene of chosen) if (!isComparison(scene)) movementOf(scene)
// --click-sound turns the sound on, with the config's file and volume when it has them.
const clickSound = config.clickSound || flags['click-sound']
loadClickSound(clickSound) // fails early on a missing or unreadable file
const fileOf =
  style.file ?? ((id: string) => (styleName === 'default' ? `${id}.mp4` : `${id}.${styleName}.mp4`))

const sheetOf = (file: string) => file.replace(/\.mp4$/, '.sheet.jpg')
/** A draft's storyboard, its beats and what to fix. */
async function report(browser: Browser, director: Director, file: string, end: number) {
  const beats = [...director.beats].sort((a, b) => a.time - b.time)
  await makeSheet(browser, file, sheetOf(file), beats.map(beat => beat.time))
  for (const { time, what } of beats) console.log(`  ${time.toFixed(1).padStart(5)} s  ${what}`)
  const { still, pressed, sideways } = director
  const phone = style.format ? style.format !== 'wide' : viewport.width / viewport.height < 1.2
  const problems = draftProblems({ end, still, pressed, sideways, phone, scale: director.pixelWidth * PHONE_WIDTH })
  for (const problem of problems) console.log(`  ! ${problem}`)
  console.log(`  storyboard: ${sheetOf(file)}`)
}

// The browser first: on a new machine it is downloaded before the app's server starts.
const browser = await launchChromium(config.clock === 'slowmo')
const server: RunningServer =
  typeof config.server === 'string' ? { url: config.server } : await config.server()
const failed: string[] = []
const recorded: string[] = []
const manifest: ManifestScene[] = []
const note = (entry: ManifestScene) => manifest.push(entry)
try {
  for (const scene of chosen) {
    if (isComparison(scene)) {
      // A look sets a comparison in any format. On the plain stage, which has one shape, only the default style has it.
      const look = scene.stage && flags.look === undefined ? undefined : chosenLook
      if (styleName !== 'default' && !(look && style.format)) {
        note({ id: scene.id, title: scene.title, kind: 'comparison', status: 'skipped' })
        console.log(`- ${scene.id}: skipped (a comparison has no ${styleName} style)`)
        continue
      }
      const started = Date.now()
      const file = join(outDir, fileOf(scene.id))
      try {
        const length = await recordComparison(browser, look ? { ...scene, stage: undefined } : scene, file, {
          look,
          baseUrl: server.url,
          workDir: join(workRoot, scene.id),
          context: config.context,
          director: {
            motion: movementOf(),
            ui: config.ui,
            fps: config.fps,
            every,
            slowmo: config.slowmo,
            clock: config.clock,
            pointer,
            maxStall: config.maxStall,
            clickSound,
          },
          deviceScaleFactor: quality.deviceScaleFactor,
          encode: quality.encode,
          captionPlace,
        })
        recorded.push(file)
        if (flags.draft) await makeSheet(browser, file, sheetOf(file))
        note({ id: scene.id, title: scene.title, kind: 'comparison', status: 'ok', file, seconds: length })
        console.log(
          `✓ ${scene.id}: ${length.toFixed(1)} s comparison (${((Date.now() - started) / 1000).toFixed(0)} s total) -> ${file}`
        )
        if (flags.draft) console.log(`  sheet: ${sheetOf(file)}`)
      } catch (error) {
        if (error instanceof SkipScene) {
          note({ id: scene.id, title: scene.title, kind: 'comparison', status: 'skipped' })
          console.log(`- ${scene.id}: skipped (${error.message})`)
          continue
        }
        failed.push(scene.id)
        const message = error instanceof Error ? error.message : String(error)
        note({ id: scene.id, title: scene.title, kind: 'comparison', status: 'failed', error: message })
        console.error(`✗ ${scene.id}: ${message}`)
      }
      continue
    }
    const script = scriptOf(scene)
    if (!script) {
      note({ id: scene.id, title: scene.title, kind: 'scene', status: 'skipped' })
      console.log(`- ${scene.id}: skipped (no ${styleName} script)`)
      continue
    }
    const context = await browser.newContext({
      colorScheme: 'dark',
      locale: 'en-US',
      ...config.context,
      ...style.context,
      viewport,
      deviceScaleFactor: quality.deviceScaleFactor,
    })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    // The page falls back to another font without a word, and the video is wrong without an error.
    const lostFonts = new Set<string>()
    page.on('requestfailed', request => {
      if (request.resourceType() !== 'font' || request.failure()?.errorText === 'net::ERR_ABORTED') return
      lostFonts.add(request.url())
    })
    const started = Date.now()
    try {
      const movement = movementOf(scene)
      await Director.prepare(page, movement, pointer)
      await scene.setup(page, server.url)
      const director = new Director(page, join(workRoot, scene.id), {
        movement,
        ui: config.ui,
        fps: config.fps,
        every,
        slowmo: config.slowmo,
        clock: config.clock,
        pointer,
        maxStall: config.maxStall,
        clickSound,
        cursor: scene.cursor,
        mobile: style.context?.isMobile ?? config.context?.isMobile,
        captions: { place: captionPlace, theme: captionTheme },
        // As sharp as the page is large in the video.
        capture: {
          width: chosenLook
            ? lookLayout(chosenLook.look, viewport, quality.encode.width, true, style.format).content.width
            : quality.encode.width,
        },
      })
      await director.start()
      await script(director)
      const end = await director.stop()
      const file = join(outDir, fileOf(scene.id))
      const length = await director.encode(file, end, { ...quality.encode, frame, look: chosenLook })
      recorded.push(file)
      note({ id: scene.id, title: scene.title, kind: 'scene', status: 'ok', file, seconds: length })
      console.log(
        `✓ ${scene.id}: ${length.toFixed(1)} s video (captured ${end.toFixed(1)} s, ${((Date.now() - started) / 1000).toFixed(0)} s total) -> ${file}`
      )
      for (const held of director.held) console.log(`  ${held}`)
      if (flags.draft) await report(browser, director, file, length)
      if (errors.length) console.warn(`  page errors: ${errors.join(' | ')}`)
      for (const url of lostFonts) console.warn(`! ${scene.id}: a font did not load, so its text is in another: ${url}`)
    } catch (error) {
      if (error instanceof SkipScene) {
        note({ id: scene.id, title: scene.title, kind: 'scene', status: 'skipped' })
        console.log(`- ${scene.id}: skipped (${error.message})`)
        continue
      }
      failed.push(scene.id)
      const shot = join(outDir, `${scene.id}.failed.png`)
      const saved = await page.screenshot({ path: shot }).then(
        () => true,
        () => false
      )
      const message = error instanceof Error ? error.message : String(error)
      note({
        id: scene.id,
        title: scene.title,
        kind: 'scene',
        status: 'failed',
        error: message,
        screenshot: saved ? shot : undefined,
      })
      console.error(`✗ ${scene.id}: ${message}\n  screenshot: ${shot}`)
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close?.()
}

if (flags.gif)
  for (const file of recorded) {
    const gif = file.replace(/\.mp4$/, '.gif')
    makeGif(file, gif)
    console.log(`✓ ${gif}`)
  }

const reel = join(outDir, 'reel.mp4')
if (flags.reel && recorded.length > 1) {
  // The reel joins this run's videos in scene order; they share encoder settings, so the picture is not
  // re-encoded.
  const list = join(workRoot, 'reel.txt')
  writeFileSync(list, recorded.map(file => `file '${file}'`).join('\n'))
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      '-c',
      'copy',
      // Copied AAC adds its encoder's padding at every join, so later chapters' clicks came late: join the decoded
      // sound on the videos' own times instead.
      ...(clickSound ? ['-af', 'aresample=async=1:min_hard_comp=0.001', '-c:a', 'aac', '-b:a', '160k'] : []),
      '-movflags',
      '+faststart',
      reel,
    ],
    { stdio: 'inherit' }
  )
  console.log(`✓ reel: ${reel} (${recorded.length} videos)`)
}

if (flags.publish) {
  const target = resolve(flags.publish)
  mkdirSync(target, { recursive: true })
  const files = [
    ...recorded,
    ...recorded.map(f => f.replace(/\.mp4$/, '.jpg')),
    ...(flags.gif ? recorded.map(f => f.replace(/\.mp4$/, '.gif')) : []),
    ...(flags.reel ? [reel] : []),
  ]
  for (const file of files) if (existsSync(file)) copyFileSync(file, join(target, basename(file)))
  console.log(`✓ published to ${target}`)
}

if (flags.manifest) {
  const file = resolve(flags.manifest)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(
    file,
    `${JSON.stringify({ version: 1, style: styleName, preview: flags.preview, scenes: manifest }, null, 2)}\n`
  )
  console.log(`✓ manifest: ${file}`)
}

if (failed.length) {
  console.error(`${failed.length} scene(s) failed: ${failed.join(', ')}`)
  process.exit(1)
}
