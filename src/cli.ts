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
 *   evertake --look poster                # the finished look: daylight (default), dusk, paper, paper-dark,
 *                                       # graphite, backlight, poster, keynote, split, laptop, blueprint,
 *                                       # steps, chat, chapters, block, edge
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
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createJiti } from 'jiti'
import type { Browser } from 'playwright'
import { type ComparisonScene, isComparison, recordComparison } from './compare.ts'
import { BUILT_IN_STYLES, type DemoConfig, type RunningServer } from './config.ts'
import { type ClickEffect, type CursorOptions, cursorScript, type CursorSize, type CursorStyle } from './cursor.ts'
import { DRAFT_EVERY, draftProblems, PHONE_WIDTH } from './draft.ts'
import { Director, type DirectorOptions, type Scene, SkipScene } from './director.ts'
import { addSilence, coverOf, ffmpeg, hasFfmpeg, hasSound } from './ffmpeg.ts'
import { type FrameStyle, resolveFrame } from './frame.ts'
import { lookLayout, lookPage, resolveLook } from './look.ts'
import { DEFAULT_LOOK, LOOKS } from './looks/index.ts'
import { DEFAULT_MOVEMENT, MOVEMENTS, resolveMovement } from './movement.ts'
import { makeGif, type ManifestScene, runPr } from './pr.ts'
import { runFolder } from './run-folder.ts'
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
import { makeSheet } from './sheet.ts'
import { loadClickSound, loadSound } from './sound.ts'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

// What went wrong, without a stack trace that means nothing to the project. DEMO_DEBUG=1 shows it.
process.on('uncaughtException', error => {
  console.error(process.env.DEMO_DEBUG ? error : `✗ ${messageOf(error)}`)
  process.exit(1)
})

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const { values: flags, positionals: words } = parseArgs({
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

function help() {
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  const [, text = ''] = /\/\*\*([\s\S]*?)\*\//.exec(source) ?? []
  console.log(text.replace(/^ \* ?/gm, '').trim())
}

function needFfmpeg() {
  if (!hasFfmpeg()) throw new Error('ffmpeg is not on PATH')
}

/** Sets a project up. */
async function init() {
  const dir = process.cwd()
  const pkg = readPackageJson(dir)
  if (!pkg) throw new Error("no package.json here; run `evertake init` in your app's folder")
  const manager = packageManagerOf(dir)
  const app = guessApp(pkg, manager, existsSync(join(dir, 'index.html')))
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }

  // 1. evertake and playwright as dev dependencies, with the project's own package manager.
  const { version } = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version: string }
  const missing = [
    ...(deps.evertake ? [] : [version === '0.0.0' ? 'evertake' : `evertake@${version}`]),
    ...(deps.playwright ? [] : ['playwright']),
  ]
  if (missing.length && !flags['skip-install']) {
    const [command, ...args] = addDevCommand(manager, missing, dir)
    console.log(`… ${[command, ...args].join(' ')}`)
    if (spawnSync(command ?? 'npm', args, { stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0)
      throw new Error(`could not add ${missing.join(' and ')}; run the command above yourself`)
  }

  // 2. The files: a config that starts this app, a first scene, the agent skill and the PR workflow.
  const own = (file: string) => () => readFileSync(join(PACKAGE_ROOT, file), 'utf8')
  const { server } = app
  const files: [string, () => string][] = [
    ['demo.config.ts', server ? () => configWithServer(server) : own('templates/demo.config.ts')],
    ['demo/scenes.ts', own('templates/scenes.ts')],
    // the same skill twice: Claude Code reads .claude, Codex and Gemini CLI read .agents
    ['.claude/skills/record-ui-demo/SKILL.md', own('skills/record-ui-demo/SKILL.md')],
    ['.agents/skills/record-ui-demo/SKILL.md', own('skills/record-ui-demo/SKILL.md')],
    ['.github/workflows/demos.yml', own('templates/evertake.yml')],
  ]
  for (const [name, content] of files) {
    const to = resolve(name)
    if (existsSync(to) && !flags.force) {
      console.log(`- ${to} exists, kept (--force to overwrite)`)
      continue
    }
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, content())
    console.log(`✓ ${to}`)
  }
  console.log(`✓ demo.config.ts starts the app with ${server ? app.name : 'Vite'}`)
  if (addScript(dir, 'demo', 'evertake')) console.log('✓ package.json: "demo": "evertake"')
  if (ignore(dir, 'demos/')) console.log('✓ .gitignore: demos/')

  // 3. The machine: Chromium (downloaded here) and ffmpeg (only named; evertake installs no system packages).
  if (!flags['skip-install'] && !(await chromiumStatus(dir)).ok) installChromium(dir)
  const ffmpeg = ffmpegStatus()
  console.log(ffmpeg.ok ? `✓ ${ffmpeg.detail}` : `✗ ffmpeg ${ffmpeg.detail}: ${ffmpegInstallHint()}`)

  console.log(`\nNext: write your first scene in demo/scenes.ts (or ask your coding agent: the skill is in
.claude/skills and .agents/skills), then \`${{ npm: 'npx', bun: 'bunx', pnpm: 'pnpm', yarn: 'yarn' }[manager]} evertake --draft\`. SOP: node_modules/evertake/SOP.md`)
}

/** What this machine and project still need. */
async function runDoctor() {
  const checks = await doctor(process.cwd(), flags.config)
  for (const { ok, name, detail, fix } of checks)
    console.log(`${ok ? '✓' : '✗'} ${name}: ${detail}${ok ? '' : `\n    fix: ${fix}`}`)
  if (checks.some(check => !check.ok)) process.exit(1)
}

function about(table: Record<string, { about: string }>, fallback: string) {
  for (const [name, { about }] of Object.entries(table))
    console.log(`${name.padEnd(12)}${about}${name === fallback ? ' (default)' : ''}`)
}

const sheetOf = (video: string) => video.replace(/\.mp4$/, '.sheet.jpg')

/** Contact sheet of a video. */
async function sheet() {
  const [, video, out = video && sheetOf(video)] = words
  if (!video) throw new Error('usage: evertake sheet <video.mp4> [out.jpg]')
  if (!existsSync(video))
    throw new Error(`no video at ${video}; a scene that failed writes demos/<scene>.failed.png instead`)
  needFfmpeg()
  const browser = await launchChromium()
  await makeSheet(browser, video, out!).finally(() => browser.close())
  console.log(`✓ ${out}`)
}

/** Compares a pull request's run with its base's. */
async function pr() {
  const { head, base, out, sha } = flags
  if (!head || !out) throw new Error('usage: evertake pr --head <manifest> [--base <manifest>] --out <dir>')
  needFfmpeg()
  const browser = await launchChromium()
  try {
    const rows = await runPr(browser, {
      head: resolve(head),
      base: base ? resolve(base) : undefined,
      out,
      mediaUrl: flags['media-url'],
      runUrl: flags['run-url'],
      sha,
      baseNote: flags['base-note'],
    })
    console.log(`✓ ${join(resolve(out), 'comment.md')} (${rows.length} scenes)`)
  } finally {
    await browser.close()
  }
}

async function record() {
  const configPath = resolve(flags.config)
  if (!existsSync(configPath))
    throw new Error(`no ${basename(configPath)} here; run \`evertake init\` or pass --config`)
  // The project's config and scenes are TypeScript; jiti loads them without a build step or a loader flag.
  const jiti = createJiti(import.meta.url, { interopDefault: true, moduleCache: false })
  const config = await jiti.import<DemoConfig>(configPath, { default: true })
  const { scenes } = config
  const styles = { ...BUILT_IN_STYLES, ...config.styles }
  const styleName = flags.style
  const style = styles[styleName]
  if (!style) throw new Error(`unknown style ${styleName}; pick from ${Object.keys(styles).join(', ')}`)

  if (flags.list) {
    for (const scene of scenes) {
      const extra = isComparison(scene) ? [`compare, ${scene.mode ?? 'together'}`] : Object.keys(scene.styles ?? {})
      console.log(`${scene.id.padEnd(22)} ${scene.title}${extra.length ? `  [${extra.join(', ')}]` : ''}`)
    }
    return
  }

  const unknown = words.filter(id => !scenes.some(scene => scene.id === id))
  // With --manifest (a pull request's base run), a scene this branch does not have yet is not an error.
  if (unknown.length && flags.manifest) console.log(`- ${unknown.join(', ')}: not in this config, skipped`)
  else if (unknown.length)
    throw new Error(`unknown scene ${unknown.join(', ')}; pick from ${scenes.map(scene => scene.id).join(', ')}`)
  const chosen = words.length ? scenes.filter(scene => words.includes(scene.id)) : scenes
  needFfmpeg()

  const { draft } = flags
  const quick = draft || flags.preview
  if (draft && config.clock === 'slowmo')
    throw new Error("--draft needs the stepped clock (clock: 'frames'); use --preview")
  // Drafts and previews go to their own folders so they never overwrite a finished video.
  const baseOut = resolve(flags.out ?? config.outDir ?? 'demos')
  const outDir = quick && !flags.out ? join(baseOut, draft ? 'draft' : 'preview') : baseOut
  // A folder for each output folder and style, and in it one for each run, so the same scenes can be filmed side by side.
  const workRoot = runFolder(
    resolve(
      config.workDir ?? 'node_modules/.cache/evertake',
      `${relative('.', outDir).replace(/[^\w-]+/g, '_')}-${styleName}`
    )
  )
  mkdirSync(outDir, { recursive: true })

  // The look: --look or --frame, else the style's, else the config's, else the default look. A frame at a nearer place
  // than any look turns the look off.
  const chooseLook = () => {
    if (flags.look !== undefined && flags.frame !== undefined)
      throw new Error('--look and --frame: pass one, a frame takes the place of a look')
    for (const [name, at] of [['style', style], ['config', config]] as const)
      if (at.look !== undefined && at.frame !== undefined)
        throw new Error(`the ${name} sets look and frame: keep one, a frame takes the place of a look`)
    const nearest = [style, config].find(at => at.look !== undefined || at.frame !== undefined)
    if (flags.frame !== undefined || (flags.look === undefined && nearest?.frame !== undefined)) return undefined
    const own = nearest?.look ?? DEFAULT_LOOK
    const { name, accent, page, number } = typeof own === 'string' ? { name: own } : own
    return resolveLook(
      {
        name: flags.look ?? name,
        accent: flags.accent ?? accent,
        page: flags.page === undefined ? page : Number(flags.page),
        number,
      },
      { ...LOOKS, ...config.looks },
      style.format
    )
  }
  const look = chooseLook()
  if (flags.accent !== undefined && !look) throw new Error('--accent colours a look, and this run has a frame')
  if (flags.page !== undefined && !(look && style.format))
    throw new Error('--page sets the page width in a look; with a frame, or a style that has no format, set the viewport')
  // The page: sized to fill the look's window when the style leaves that to the look.
  const viewport = look && style.format ? lookPage(look.look, style.format) : style.viewport
  // A preview is 960 px wide, or 540 for a portrait style, so it is never taller than 960 px.
  const previewWidth = viewport.width / viewport.height < 0.8 ? 540 : 960
  const deviceScaleFactor = quick ? 1 : (config.pixelRatio ?? 2)
  const encode = quick
    ? { width: previewWidth, preset: 'veryfast', crf: 26 }
    : { width: style.width, preset: 'fast', crf: 17 }
  const captions = {
    place: config.captions?.place ?? style.captions ?? 'band',
    theme: config.captions?.theme ?? (config.context?.colorScheme === 'light' ? 'light' : 'dark'),
  } as const
  // The frame: --frame names the style over the config's and the style's (keeping their theme and background).
  const ownFrame = style.frame ?? config.frame ?? (look ? false : 'studio')
  const frame =
    flags.frame === undefined
      ? ownFrame
      : { ...(typeof ownFrame === 'object' && ownFrame), style: flags.frame as FrameStyle }
  resolveFrame(frame) // fails early on an unknown name
  // The cursor: the style's over the config's, over the two short names; --cursor, --cursor-size and
  // --click set one axis each.
  const asCursor = (value?: CursorStyle | CursorOptions) => (typeof value === 'string' ? { style: value } : value)
  const pointer: CursorOptions = {
    ...(typeof look?.look.cursor === 'function' ? look.look.cursor(look.accent) : look?.look.cursor),
    ...(config.cursorColor && { color: config.cursorColor }),
    ...(config.cursorLabel && { name: config.cursorLabel }),
    ...asCursor(config.cursor),
    ...asCursor(style.cursor),
    ...(flags.cursor !== undefined && { style: flags.cursor as CursorStyle }),
    ...(flags['cursor-size'] !== undefined && { size: flags['cursor-size'] as CursorSize }),
    ...(flags.click !== undefined && { click: flags.click as ClickEffect }),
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
  const { ui, fps, slowmo, clock, maxStall, sounds } = config
  // The same browser films in real time and shows view transitions: the one with a frame rate limit.
  const limited = clock === 'slowmo' || Boolean(config.viewTransitions)
  for (const name of Object.keys(sounds ?? {})) loadSound(name, sounds)
  const directing: DirectorOptions = { ui, fps, every: draft ? DRAFT_EVERY : 1, slowmo, clock, maxStall, pointer, clickSound, sounds, viewTransitions: limited }
  const copyVideos = clock !== 'slowmo' && !config.gpu
  const fileOf = style.file ?? ((id: string) => (styleName === 'default' ? `${id}.mp4` : `${id}.${styleName}.mp4`))

  /** A draft's storyboard; its beats and what to fix, as lines to print. */
  async function report(browser: Browser, director: Director, file: string, end: number) {
    const beats = [...director.beats].sort((a, b) => a.time - b.time)
    await makeSheet(browser, file, sheetOf(file), beats.map(beat => beat.time))
    const { still, pressed, sideways } = director
    const phone = style.format ? style.format !== 'wide' : viewport.width / viewport.height < 1.2
    const problems = draftProblems({ end, still, pressed, sideways, phone, scale: director.pixelWidth * PHONE_WIDTH })
    return [
      ...beats.map(({ time, what }) => `  ${time.toFixed(1).padStart(5)} s  ${what}`),
      ...problems.map(problem => `  ! ${problem}`),
      `  storyboard: ${sheetOf(file)}`,
    ]
  }

  /** Records a comparison; returns its length and what to say about it. */
  async function filmComparison(browser: Browser, baseUrl: string, scene: ComparisonScene, file: string) {
    // A look sets a comparison in any format. On the plain stage, which has one shape, only the default style has it.
    const own = scene.stage && flags.look === undefined ? undefined : look
    if (styleName !== 'default' && !(own && style.format)) throw new SkipScene(`a comparison has no ${styleName} style`)
    const seconds = await recordComparison(browser, own ? { ...scene, stage: undefined } : scene, file, {
      look: own,
      baseUrl,
      workDir: join(workRoot, scene.id),
      context: config.context,
      director: { ...directing, motion: movementOf() },
      copyVideos,
      deviceScaleFactor,
      encode,
      captionPlace: captions.place,
    })
    if (draft) await makeSheet(browser, file, sheetOf(file))
    return { seconds, what: 'comparison (', notes: draft ? [`  sheet: ${sheetOf(file)}`] : [], warnings: [] }
  }

  async function filmScene(browser: Browser, baseUrl: string, scene: Scene, file: string) {
    const script =
      styleName === 'default' ? scene.run : (scene.styles?.[styleName] ?? (style.reusesRun ? scene.run : undefined))
    if (!script) throw new SkipScene(`no ${styleName} script`)
    const context = await browser.newContext({
      colorScheme: 'dark',
      locale: 'en-US',
      bypassCSP: true, // or an app's policy keeps the cursor's and the notes' styles out
      ...config.context,
      ...style.context,
      viewport,
      deviceScaleFactor,
    })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    // The page falls back to another font without a word, and the video is wrong without an error.
    const lostFonts = new Set<string>()
    page.on('requestfailed', request => {
      if (request.resourceType() === 'font' && request.failure()?.errorText !== 'net::ERR_ABORTED')
        lostFonts.add(request.url())
    })
    try {
      const movement = movementOf(scene)
      await Director.prepare(page, movement, pointer, copyVideos, limited)
      await scene.setup(page, baseUrl)
      // As sharp as the page is large in the video.
      const layout = look && lookLayout(look.look, viewport, encode.width, true, style.format)
      const director = new Director(page, join(workRoot, scene.id), {
        ...directing,
        movement,
        cursor: scene.cursor,
        mobile: style.context?.isMobile ?? config.context?.isMobile,
        captions,
        capture: { width: layout?.content.width ?? encode.width },
      })
      await director.start()
      await script(director)
      const end = await director.stop()
      const seconds = await director.encode(file, end, { ...encode, frame, look })
      const notes = director.held.map(held => `  ${held}`)
      if (draft) notes.push(...(await report(browser, director, file, seconds)))
      const warnings = [...lostFonts].map(
        url => `! ${scene.id}: a font did not load, so its text is in another: ${url}`
      )
      if (errors.length) warnings.unshift(`  page errors: ${errors.join(' | ')}`)
      return { seconds, what: `video (captured ${end.toFixed(1)} s, `, notes, warnings }
    } catch (error) {
      if (!(error instanceof SkipScene)) await page.screenshot({ path: failedShot(scene) }).catch(() => undefined)
      throw error
    } finally {
      await context.close()
    }
  }
  const failedShot = (scene: Scene) => join(outDir, `${scene.id}.failed.png`)

  // The browser first: on a new machine it is downloaded before the app's server starts.
  const browser = await launchChromium(limited, config.gpu)
  const server: RunningServer = typeof config.server === 'string' ? { url: config.server } : await config.server()
  const failed: string[] = []
  const recorded: string[] = []
  const manifest: ManifestScene[] = []
  try {
    for (const scene of chosen) {
      const { id, title } = scene
      const entry = { id, title, kind: isComparison(scene) ? 'comparison' : 'scene' } as const
      const started = Date.now()
      const file = join(outDir, fileOf(id))
      try {
        const { seconds, what, notes, warnings } = isComparison(scene)
          ? await filmComparison(browser, server.url, scene, file)
          : await filmScene(browser, server.url, scene, file)
        recorded.push(file)
        manifest.push({ ...entry, status: 'ok', file, seconds })
        const took = ((Date.now() - started) / 1000).toFixed(0)
        console.log(`✓ ${id}: ${seconds.toFixed(1)} s ${what}${took} s total) -> ${file}`)
        for (const line of notes) console.log(line)
        for (const warning of warnings) console.warn(warning)
      } catch (thrown) {
        const error = messageOf(thrown)
        if (thrown instanceof SkipScene) {
          manifest.push({ ...entry, status: 'skipped' })
          console.log(`- ${id}: skipped (${error})`)
          continue
        }
        failed.push(id)
        const shot = isComparison(scene) ? undefined : failedShot(scene)
        manifest.push({ ...entry, status: 'failed', error, screenshot: shot && existsSync(shot) ? shot : undefined })
        console.error(`✗ ${id}: ${error}${shot ? `\n  screenshot: ${shot}` : ''}`)
      }
    }
  } finally {
    await browser.close()
    await server.close?.()
  }

  const gifOf = (video: string) => video.replace(/\.mp4$/, '.gif')
  if (flags.gif)
    for (const file of recorded) {
      makeGif(file, gifOf(file))
      console.log(`✓ ${gifOf(file)}`)
    }

  const reel = join(outDir, 'reel.mp4')
  if (flags.reel && recorded.length > 1) {
    // The reel joins this run's videos in scene order; they share encoder settings, so the picture is not
    // re-encoded.
    const list = join(workRoot, 'reel.txt')
    // A sound track must run through all of them: a video without one gets silence.
    const audible = recorded.map(hasSound)
    const heard = audible.includes(true)
    const chapters = recorded.map((file, i) => {
      if (!heard || audible[i]) return file
      const silent = join(workRoot, `reel-${i}.mp4`)
      addSilence(file, silent)
      return silent
    })
    writeFileSync(list, chapters.map(file => `file '${file}'`).join('\n'))
    // Copied AAC adds its encoder's padding at every join, so later chapters' clicks came late: join the decoded
    // sound on the videos' own times instead.
    const sound = heard ? ['-af', 'aresample=async=1:min_hard_comp=0.001', '-c:a', 'aac', '-b:a', '160k'] : []
    ffmpeg('-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', ...sound, '-movflags', '+faststart', reel)
    console.log(`✓ reel: ${reel} (${recorded.length} videos)`)
  }

  if (flags.publish) {
    const target = resolve(flags.publish)
    mkdirSync(target, { recursive: true })
    const files = [...recorded.flatMap(file => [file, coverOf(file), ...(flags.gif ? [gifOf(file)] : [])]), ...(flags.reel ? [reel] : [])]
    for (const file of files) if (existsSync(file)) copyFileSync(file, join(target, basename(file)))
    console.log(`✓ published to ${target}`)
  }

  if (flags.manifest) {
    const file = resolve(flags.manifest)
    mkdirSync(dirname(file), { recursive: true })
    const run = { version: 1, style: styleName, preview: flags.preview, scenes: manifest }
    writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`)
    console.log(`✓ manifest: ${file}`)
  }

  if (failed.length) {
    console.error(`${failed.length} scene(s) failed: ${failed.join(', ')}`)
    process.exit(1)
  }
}

const COMMANDS: Record<string, () => void | Promise<void>> = {
  init,
  doctor: runDoctor,
  looks: () => about(LOOKS, DEFAULT_LOOK),
  movements: () => about(MOVEMENTS, DEFAULT_MOVEMENT),
  sheet,
  pr,
}
const command = Object.hasOwn(COMMANDS, words[0] ?? '') ? COMMANDS[words[0]] : record
await (flags.help ? help : command)()
process.exit(0)
