/**
 * evertake: records the scenes of a project's `demo.config.ts` to MP4. SOP: SOP.md in this package.
 *
 *   evertake --list                      # scene ids (and which styles each has)
 *   evertake --preview <scene>           # fast 960 px pass to demos/preview/, while writing a scene
 *   evertake <scene…>                    # final videos, one MP4 + JPEG cover per scene
 *   evertake                             # every scene
 *   evertake --style spec <scene>        # another style (square, captioned beats, spec marks)
 *   evertake --style vertical            # 9:16 for Shorts and Reels (each scene's run on a phone-width page)
 *   evertake --gif                       # also write a GIF next to each video (720 px, 12 fps)
 *   evertake --reel <cmp…>               # comparison scenes, joined as chapters of one video
 *   evertake --publish <dir>             # also copy the MP4s and covers there
 *   evertake --reel                      # optional: also join this run's videos into reel.mp4
 *   evertake sheet <video.mp4> [out.jpg] # timestamped contact sheet, to review a preview
 *   evertake init                        # add demo.config.ts, a scene, the agent skill and a PR workflow
 *   evertake pr --head <manifest> [--base <manifest>] --out <dir>
 *                                        # a pull request's changed scenes side by side, GIFs and comment.md
 *
 * Flags: --config <file> (default demo.config.ts), --out <dir>, --manifest <file> (a JSON record of the run,
 * which `evertake pr` reads). `pr` also takes --media-url, --run-url and --sha for the comment.
 * Env: CHROMIUM_PATH for a Chromium other than Playwright's own. Needs ffmpeg on PATH.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createJiti } from 'jiti'
import { BUILT_IN_STYLES, type DemoConfig, type RunningServer } from './config.ts'
import { isComparison, recordComparison } from './compare.ts'
import { Director, SkipScene } from './director.ts'
import { makeGif, type ManifestScene, runPr } from './pr.ts'

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: 'string', default: 'demo.config.ts' },
    list: { type: 'boolean', default: false },
    preview: { type: 'boolean', default: false },
    reel: { type: 'boolean', default: false },
    style: { type: 'string', default: 'default' },
    out: { type: 'string' },
    publish: { type: 'string' },
    force: { type: 'boolean', default: false },
    manifest: { type: 'string' },
    gif: { type: 'boolean', default: false },
    head: { type: 'string' },
    base: { type: 'string' },
    'media-url': { type: 'string' },
    'run-url': { type: 'string' },
    sha: { type: 'string' },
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

// ---------- init: scaffold a project ----------

if (positionals[0] === 'init') {
  const copies: [string, string][] = [
    [join(PACKAGE_ROOT, 'templates/demo.config.ts'), resolve('demo.config.ts')],
    [join(PACKAGE_ROOT, 'templates/scenes.ts'), resolve('demo/scenes.ts')],
    [
      join(PACKAGE_ROOT, 'skills/record-ui-demo/SKILL.md'),
      resolve('.claude/skills/record-ui-demo/SKILL.md'),
    ],
    [join(PACKAGE_ROOT, 'templates/evertake.yml'), resolve('.github/workflows/demos.yml')],
  ]
  for (const [from, to] of copies) {
    if (existsSync(to) && !flags.force) {
      console.log(`- ${to} exists, kept (--force to overwrite)`)
      continue
    }
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
    console.log(`✓ ${to}`)
  }
  console.log(
    '\nNext: add "demo:record": "evertake" to package.json scripts, add demos/ to .gitignore,'
  )
  console.log(
    'point `server` in demo.config.ts at your app and write your first scene. SOP: node_modules/evertake/SOP.md'
  )
  process.exit(0)
}

// ---------- sheet: contact sheet of a video ----------

if (positionals[0] === 'sheet') {
  const video = positionals[1]
  if (!video) throw new Error('usage: evertake sheet <video.mp4> [out.jpg]')
  const out = positionals[2] ?? video.replace(/\.mp4$/, '.sheet.jpg')
  if (!hasFfmpeg()) throw new Error('ffmpeg is not on PATH')
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-i',
      video,
      '-vf',
      "fps=1,scale=384:-1,drawtext=text='%{pts\\:hms}':x=4:y=4:fontsize=18:fontcolor=yellow:box=1:boxcolor=black,tile=5x5",
      '-frames:v',
      '1',
      out,
    ],
    { stdio: 'inherit' }
  )
  console.log(`✓ ${out}`)
  process.exit(0)
}

// ---------- pr: compare a pull request's run with its base's ----------

if (positionals[0] === 'pr') {
  if (!flags.head || !flags.out)
    throw new Error('usage: evertake pr --head <manifest> [--base <manifest>] --out <dir>')
  if (!hasFfmpeg()) throw new Error('ffmpeg is not on PATH')
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  try {
    const rows = await runPr(browser, {
      head: resolve(flags.head),
      base: flags.base ? resolve(flags.base) : undefined,
      out: flags.out,
      mediaUrl: flags['media-url'],
      runUrl: flags['run-url'],
      sha: flags.sha,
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
  throw new Error(`no ${basename(configPath)} here; run \`demo-recorder init\` or pass --config`)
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
if (unknown.length)
  throw new Error(
    `unknown scene ${unknown.join(', ')}; pick from ${scenes.map(scene => scene.id).join(', ')}`
  )
const chosen = ids.length ? scenes.filter(scene => ids.includes(scene.id)) : scenes
if (!hasFfmpeg()) throw new Error('ffmpeg is not on PATH')

// Previews go to their own folder so they never overwrite a finished video.
const baseOut = resolve(flags.out ?? config.outDir ?? 'demos')
const outDir = flags.preview && !flags.out ? join(baseOut, 'preview') : baseOut
const workRoot = resolve(config.workDir ?? 'node_modules/.cache/evertake')
mkdirSync(outDir, { recursive: true })
const quality = flags.preview
  ? {
      deviceScaleFactor: 1,
      // 960 px wide, or 540 for a portrait style, so a preview is never taller than 960 px.
      encode: {
        width: style.viewport.width >= style.viewport.height ? 960 : 540,
        preset: 'veryfast',
        crf: 26,
      },
    }
  : { deviceScaleFactor: 2, encode: { width: style.width, preset: 'slow', crf: 18 } }
const captionPlace = config.captions?.place ?? style.captions ?? 'band'
const captionTheme =
  config.captions?.theme ?? (config.context?.colorScheme === 'light' ? 'light' : 'dark')
const fileOf =
  style.file ?? ((id: string) => (styleName === 'default' ? `${id}.mp4` : `${id}.${styleName}.mp4`))

const { chromium } = await import('playwright')
const server: RunningServer =
  typeof config.server === 'string' ? { url: config.server } : await config.server()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const failed: string[] = []
const recorded: string[] = []
const manifest: ManifestScene[] = []
const note = (entry: ManifestScene) => manifest.push(entry)
try {
  for (const scene of chosen) {
    if (isComparison(scene)) {
      // A comparison has one look of its own (a stage with two panels): it records in the default style only.
      if (styleName !== 'default') {
        note({ id: scene.id, title: scene.title, kind: 'comparison', status: 'skipped' })
        console.log(`- ${scene.id}: skipped (a comparison has no ${styleName} style)`)
        continue
      }
      const started = Date.now()
      const file = join(outDir, fileOf(scene.id))
      try {
        const length = await recordComparison(browser, scene, file, {
          baseUrl: server.url,
          workDir: join(workRoot, scene.id),
          context: config.context,
          director: {
            motion: config.motion,
            ui: config.ui,
            fps: config.fps,
            slowmo: config.slowmo,
            cursorLabel: config.cursorLabel,
            cursorColor: config.cursorColor,
            maxStall: config.maxStall,
          },
          deviceScaleFactor: quality.deviceScaleFactor,
          encode: quality.encode,
          captionPlace,
        })
        recorded.push(file)
        note({ id: scene.id, title: scene.title, kind: 'comparison', status: 'ok', file, seconds: length })
        console.log(
          `✓ ${scene.id}: ${length.toFixed(1)} s comparison (${((Date.now() - started) / 1000).toFixed(0)} s total) -> ${file}`
        )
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
      viewport: style.viewport,
      deviceScaleFactor: quality.deviceScaleFactor,
    })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const started = Date.now()
    try {
      await Director.prepare(page, config.motion, config.cursorLabel, config.cursorColor)
      await scene.setup(page, server.url)
      const director = new Director(page, join(workRoot, scene.id), {
        motion: config.motion,
        ui: config.ui,
        fps: config.fps,
        slowmo: config.slowmo,
        cursorLabel: config.cursorLabel,
        cursorColor: config.cursorColor,
        maxStall: config.maxStall,
        cursor: scene.cursor,
        captions: { place: captionPlace, theme: captionTheme },
        capture: { width: quality.encode.width },
      })
      await director.start()
      await script(director)
      const end = await director.stop()
      const file = join(outDir, fileOf(scene.id))
      const length = await director.encode(file, end, quality.encode)
      recorded.push(file)
      note({ id: scene.id, title: scene.title, kind: 'scene', status: 'ok', file, seconds: length })
      console.log(
        `✓ ${scene.id}: ${length.toFixed(1)} s video (captured ${end.toFixed(1)} s, ${((Date.now() - started) / 1000).toFixed(0)} s total) -> ${file}`
      )
      if (errors.length) console.warn(`  page errors: ${errors.join(' | ')}`)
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
  // The reel joins this run's videos in scene order; they share encoder settings, so no re-encode.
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
    ...recorded.map(f => f.replace(/\.mp4$/, '.gif')),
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
