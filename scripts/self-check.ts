// The package's own CI check: the default motion token and the example's scenes pass the motion rule.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyMotion } from '../src/verify.ts'
import { DEFAULT_MOTION, EASE_OUT } from '../src/motion.ts'
import { DEFAULT_MOVEMENT, DWELL, MOVE, MOVEMENTS, PAD, REAIM, resolveMovement, type ShotName, shotZoom, ZOOM } from '../src/movement.ts'
import { filterFileOption, held } from '../src/ffmpeg.ts'
import { revealDelta, revealMargin, revealTarget, WHEEL_SPEED, wheelMoved, wheelSteps } from '../src/reveal.ts'
import { bandHeight, captionWarnings, readingSeconds, toSrt } from '../src/captions.ts'
import { comparisonCues } from '../src/compare.ts'
import { annotationAnchor, annotationLayout, annotationScale } from '../src/annotate.ts'
import { captureScale, Director } from '../src/director.ts'
import { type ClockWindow, framesFor, installClock } from '../src/clock.ts'
import { classify, COMMENT_MARKER, mediaLink, prComment, type ManifestScene } from '../src/pr.ts'
import { addDevCommand, configWithServer, guessApp, launchOptions } from '../src/setup.ts'
import { copyColors, rangeOf } from '../src/seekable.ts'
import { runFolder } from '../src/run-folder.ts'
import { urlIn } from '../src/serve.ts'
import { sheetGrid } from '../src/sheet.ts'
import { draftProblems, stillStretches, storyboardTimes } from '../src/draft.ts'
import { SOUND_EFFECTS } from '../src/sound-effects.ts'
import { alignSound, builtInClick, checkSound, limit, loadSound, mergeClicks, mergeCues, mixSounds, repitch, resolveClickSound, SOUND_RATE, soundTrack, toWav } from '../src/sound.ts'
import { keepCursorIn, onPixels, shotRect } from '../src/camera.ts'
import { keyCaps, keyCues, keyStripHeight, parseKeys } from '../src/keys.ts'
import { CLICK_EFFECTS, CURSOR_STYLES, cursorScript, resolveCursor } from '../src/cursor.ts'
import { captionState, formatOf, lookLayout, lookPage, resolveLook, STAGES, type Box, type Format } from '../src/look.ts'
import { DEFAULT_LOOK, LOOKS } from '../src/looks/index.ts'
import { pairLayout } from '../src/pair.ts'
import { barAddress, frameLayout, resolveFrame } from '../src/frame.ts'

const failures = verifyMotion({
  motion: DEFAULT_MOTION,
  sceneFiles: ['examples/basic/demo.config.ts', 'examples/shortlist/demo/scenes.ts', 'templates/scenes.ts'],
})
// A curve that is not in-out must be caught.
if (!verifyMotion({ motion: { ease: EASE_OUT, seconds: 0.8 } }).some(f => f.includes('at rest')))
  failures.push('verifyMotion missed an ease-out camera curve')
// Movement styles: each passes the motion rule, and every number in it is a token.
{
  const zooms = Object.values(ZOOM) as number[]
  const page = { width: 1400, height: 790 }
  const isOne = (table: Record<string, number>, value: number) => Object.values(table).includes(value)
  if (zooms.some((zoom, i) => Math.abs(zoom / (zooms[i - 1] ?? 1) - 1.2) > 0.005))
    failures.push('the zoom ladder is not in steps of 1.2')
  for (const [name, movement] of Object.entries(MOVEMENTS)) {
    for (const failure of verifyMotion({ motion: movement })) failures.push(`movement ${name}: ${failure}`)
    const { medium, close, detail } = movement.shots
    if (![medium, close, detail].every(zoom => zoom === 1 || zooms.includes(zoom)) || !isOne(MOVE, movement.seconds) ||
      !isOne(DWELL, movement.dwell) || !isOne(PAD, movement.pad) || !isOne(REAIM, movement.reaim))
      failures.push(`movement ${name} has a number that is not a token`)
    if (medium > close || close > detail) failures.push(`movement ${name}: its shots do not go in`)
    // Whatever the target's size, the shot shows all of it, or the whole page.
    for (const shot of ['medium', 'close', 'detail'] as ShotName[])
      for (const width of [20, 300, 600, 900, 1300, 1400])
        for (const height of [20, 300, 600, 790]) {
          const zoom = shotZoom(movement, shot, { width, height }, page)
          if (zoom > 1 && (width * zoom > page.width || height * zoom > page.height))
            failures.push(`movement ${name}: ${shot} cuts off a ${width} × ${height} target`)
        }
  }
  const { steady } = MOVEMENTS
  if (shotZoom(steady, 'close', { width: 200, height: 40 }, page) !== ZOOM.x3) failures.push('a small target does not get its shot')
  if (shotZoom(steady, 'close', { width: 900, height: 300 }, page) !== ZOOM.x2) failures.push('a wide target does not step down the ladder')
  if (shotZoom(steady, 'close', { width: 1390, height: 700 }, page) !== 1) failures.push('a page-size target is not the full frame')
  if (resolveMovement().ease !== DEFAULT_MOTION.ease || resolveMovement().seconds !== DEFAULT_MOTION.seconds || !MOVEMENTS[DEFAULT_MOVEMENT])
    failures.push('the default movement is not the default motion')
  const own = resolveMovement('snap', {}, { ease: EASE_OUT, seconds: 0.5 })
  if (own.ease !== EASE_OUT || own.seconds !== 0.5 || own.shots !== MOVEMENTS.snap.shots)
    failures.push("a project's motion token does not go over the movement's curve and length only")
  let caught = false
  try {
    resolveMovement('zoomy')
  } catch {
    caught = true
  }
  if (!caught) failures.push('an unknown movement is not refused')
}
// Scenes name their shots: a zoom or padding by hand is flagged.
{
  const file = join(mkdtempSync(join(tmpdir(), 'evertake-')), 'scenes.ts')
  const flagged = (line: string) => {
    writeFileSync(file, line)
    return verifyMotion({ sceneFiles: [file] }).length > 0
  }
  for (const line of ["await d.focus(x, 1.7)", "await d.focus(d.page.getByRole('dialog', { name: 'A' }), 2)", "await d.frame(['main'], { max: 1.8 })"])
    if (!flagged(line)) failures.push(`verifyMotion let a zoom by hand through: ${line}`)
  for (const line of ["await d.focus(x)", "await d.focus(x.nth(2), 'detail')", "await d.frame(['a', { at: 'b', axis: 'x' }], 'close')"])
    if (flagged(line)) failures.push(`verifyMotion flagged a named shot: ${line}`)
}
// The filtergraph file option follows the ffmpeg build: the old option where it exists, `-/filter_complex` where not.
if (filterFileOption('-filter_complex_script <filename>  deprecated') !== '-filter_complex_script')
  failures.push('filterFileOption dropped -filter_complex_script on an ffmpeg that has it')
if (
  filterFileOption('-filter_complex <graph>  create a complex filtergraph') !== '-/filter_complex'
)
  failures.push('filterFileOption kept -filter_complex_script on an ffmpeg without it')
// reveal: the edge margin follows the viewport, so a control near the bottom of a short panel needs no scroll.
if (revealMargin(900) !== 150)
  failures.push('revealMargin changed the 150px margin of a full-size page')
if (revealDelta({ y: 360, height: 36 }, 480) !== 0)
  failures.push('reveal scrolls a button 84px above the bottom of a 480px panel')
if (revealDelta({ y: 760, height: 36 }, 900) <= 0)
  failures.push('reveal no longer scrolls a target inside the bottom margin of a full-size page')
if (revealDelta({ y: -300, height: 36 }, 900) !== -450)
  failures.push('reveal no longer scrolls up to a target above the viewport')
if (revealDelta({ y: 5000, height: 36 }, 900) !== 4286)
  failures.push('a long reveal stops on the way instead of gliding the whole distance in one gesture')
// A wheel gesture glides: it adds up to its distance, speeds up from rest, keeps under its top speed and slows to rest.
for (const distance of [450, -450, 900, 37, 1]) {
  const steps = wheelSteps(distance, 60)
  const sum = steps.reduce((a, b) => a + b, 0)
  if (sum !== distance) failures.push(`wheelSteps(${distance}) adds up to ${sum}`)
  if (steps.some(step => Math.sign(step) !== Math.sign(distance))) failures.push(`wheelSteps(${distance}) turns back`)
  const sizes = steps.map(Math.abs)
  if (Math.max(...sizes) > Math.ceil(WHEEL_SPEED / 60)) failures.push(`wheelSteps(${distance}) goes faster than WHEEL_SPEED`)
  const peak = sizes.indexOf(Math.max(...sizes))
  if (sizes.some((size, i) => (i < peak ? size > sizes[i + 1] : i > peak && size > sizes[i - 1])))
    failures.push(`wheelSteps(${distance}) speeds up and slows down more than once`)
}
if (Math.abs(wheelSteps(900, 60)[0]) > 4 || Math.abs(wheelSteps(900, 60).at(-1)!) > 4)
  failures.push('wheelSteps starts or ends with a jump')
if (wheelSteps(0, 60).length) failures.push('wheelSteps scrolls for a distance of 0')
// A target taller than the band (a canvas, a long column) only needs the point the cursor goes to in view.
{
  const canvas = { y: 0, height: 900 }
  if (revealDelta(revealTarget(canvas, 900), 900) !== 0) failures.push('reveal scrolls a full-page canvas')
  if (revealDelta(revealTarget({ y: 0, height: 2000 }, 900, 0.9), 900) <= 0)
    failures.push('reveal leaves the bottom of a long column out of view')
}
// The address in a dev command's output, and the contact sheet's grid.
{
  const cases: [string, string | undefined][] = [
    ['  \u001b[32m➜\u001b[39m  Local:   \u001b[36mhttp://localhost:\u001b[1m5173\u001b[22m/\u001b[39m\n', 'http://localhost:5173/'],
    ['Listening on http://0.0.0.0:8000.\n', 'http://localhost:8000'],
    ['see https://example.com/docs\n', undefined],
    ['http://localhost:30', undefined], // still being written
  ]
  for (const [output, want] of cases) if (urlIn(output) !== want) failures.push(`urlIn(${output}): ${urlIn(output)}`)
  const short = sheetGrid(13, false)
  if (short.step !== 0.5 || short.columns * short.rows < 26) failures.push('a 13 s sheet has no tile every half second')
  const long = sheetGrid(60, false)
  if (long.step * long.columns * long.rows < 60) failures.push('a 60 s sheet stops before the end')
}
// reveal stops when a wheel moved nothing (a page or panel that cannot scroll).
if (wheelMoved({ y: 430 }, { y: 430.4 }))
  failures.push('wheelMoved read sub-pixel noise as a scroll')
if (!wheelMoved({ y: 430 }, { y: 390 })) failures.push('wheelMoved missed a 40px scroll')
// Captions: reading time, the too-short warning, the SRT sidecar, the band and a comparison's phases.
if (readingSeconds('Undo') !== 1.5) failures.push('readingSeconds dropped the 1.5 s floor')
if (Math.abs(readingSeconds('a'.repeat(45)) - 3) > 0.01)
  failures.push('readingSeconds no longer reads 15 characters a second')
if (Math.abs(readingSeconds('文字和按钮居中对齐了') - 10 / 6) > 0.01)
  failures.push('readingSeconds no longer reads 6 Chinese characters a second')
// A draft: each beat gets a tile, before and after it, never more than the sheet holds; and what is measured is reported.
{
  const times = storyboardTimes([0, 1.4, 4], 9, 20)
  if (times[0] !== 0 || Math.abs(times.at(-1)! - 8.9) > 1e-9) failures.push('storyboard: no first or last frame')
  for (const time of [1.3, 3.9]) if (!times.some(at => Math.abs(at - time) < 1e-9)) failures.push(`storyboard: no tile before ${time}`)
  if (times.some((at, i) => i > 0 && (at <= times[i - 1] || at - times[i - 1] > 1.51))) failures.push('storyboard: a gap, or out of order')
  const busy = Array.from({ length: 60 }, (_, i) => i * 0.4)
  if (storyboardTimes(busy, 24, 10).length > 10) failures.push('storyboard: more tiles than the sheet holds')
  if (storyboardTimes([], 0.5, 10).length !== 2) failures.push('storyboard: a very short video')
  const still = stillStretches([0, 0.5, 4], [{ start: 1, end: 1.8 }], 5)
  const lengths = still.map(({ start, end }) => (end - start).toFixed(1)).join()
  if (lengths !== '0.5,0.5,2.2,1.0') failures.push(`stillStretches: ${lengths}`)
  const pressed = [{ time: 2, what: 'click a', cut: true, text: 13 }]
  const draft = { end: 5, still, pressed, scale: 0.33, phone: true, sideways: 40 }
  if (draftProblems(draft).length !== 4) failures.push(`draftProblems: ${draftProblems(draft).join(' | ')}`)
  const fine = { ...draft, still: [{ start: 3, end: 5 }], pressed: [{ ...pressed[0], cut: false, text: 26 }], sideways: 0 }
  if (draftProblems(fine).length) failures.push(`draftProblems flagged a fine draft: ${draftProblems(fine).join(' | ')}`)
}
if (captionWarnings([{ start: 0, end: 1, title: 'One-line toasts sit 2px high' }]).length !== 1)
  failures.push('captionWarnings missed a card shown for 1 s')
if (captionWarnings([{ start: 0, end: 2, title: 'Short' }]).length)
  failures.push('captionWarnings flagged a card with time to spare')
if (
  toSrt([
    { start: 0, end: 2.5, title: 'Before' },
    { start: 2.5, end: 61.25, title: 'After', detail: 'flex-wrap: wrap' },
  ]) !==
  '1\n00:00:00,000 --> 00:00:02,500\nBefore\n\n2\n00:00:02,500 --> 00:01:01,250\nAfter\nflex-wrap: wrap\n'
)
  failures.push('toSrt wrote a malformed SRT')
if (bandHeight(900) !== 108 || bandHeight(600) !== 88)
  failures.push('bandHeight is no longer 12 % of the page, 88 px at least')
const timing = { sequential: true, beforeStart: 1.2, beforeEnd: 6, settled: 11, total: 12.8 }
const cues = comparisonCues(
  { intro: 'Intro', after: { title: 'After', detail: 'd' }, end: 'End' },
  timing
)
if (
  JSON.stringify(cues.map(cue => [cue.title, cue.start, cue.end])) !==
  JSON.stringify([
    ['Intro', 0, 6],
    ['After', 6, 11],
    ['End', 11, 12.8],
  ])
)
  failures.push('comparisonCues placed the phases wrong (each card lasts until the next one given)')
try {
  comparisonCues({ before: 'Before' }, { ...timing, sequential: false })
  failures.push('comparisonCues allowed a before card without the spotlight')
} catch {
  // expected: before / after cards need mode: 'sequential'
}
// Capture scale: the output width over the viewport, times the zoom; between 1 and the cap; never above the budget.
// until(): work outside the page's clock (a file read, a request) films no frames, however slow the machine is; a page
// that needs its clock still gets its frames.
{
  const director = new Director({ viewportSize: () => ({ width: 100, height: 100 }) } as never, '/nowhere')
  let filmed = 0
  Object.assign(director, { step: async () => void (filmed += 1) })
  const begun = performance.now()
  await director.until(async () => performance.now() - begun > 60, 'late')
  if (filmed) failures.push(`until() filmed ${filmed} frames while a file was read`)
  await director.until(async () => filmed >= 5, 'late')
  if (filmed !== 5) failures.push(`until() filmed ${filmed} frames for a page that needed 5`)
}
if (captureScale({ width: 1920, viewport: 1440, zoom: 1, maxScale: 3 }) !== 1920 / 1440)
  failures.push('captureScale no longer fills the output width on a wide shot')
if (captureScale({ width: 2400, viewport: 1200, zoom: 2.6, maxScale: 3 }) !== 3)
  failures.push('captureScale went past maxScale on a deep push-in')
if (captureScale({ width: 960, viewport: 1440, zoom: 1, maxScale: 3 }) !== 1)
  failures.push('captureScale rendered a preview below 1x')
if (captureScale({ width: 2400, viewport: 1200, zoom: 1.4, maxScale: 3, budget: 1.5 }) !== 1.5)
  failures.push('captureScale ignored the slow-frame budget')
// Annotations: the dot is the anchor, the line is straight, the bubble stays in the shot and off the target.
{
  const shot = { x: 0, y: 0, width: 1200, height: 900 }
  const toast = { x: 400, y: 500, width: 320, height: 48 }
  const base = { shot, line: 30, gap: 8, inset: 10, corner: 15, bubble: { width: 300, height: 40 } }
  const top = annotationLayout({
    ...base,
    anchor: annotationAnchor(toast, 'top'),
    target: toast,
    edge: 'top',
  })
  if (top.dot.x !== 560 || top.dot.y !== 500)
    failures.push('annotation dot is not on the middle of the top edge')
  if (top.line.x1 !== top.line.x2 || top.line.x1 !== 560)
    failures.push('annotation line is not vertical through the anchor')
  if (top.line.y2 !== top.bubble.y + top.bubble.height)
    failures.push('annotation line does not end at the bubble')
  if (top.bubble.x + top.bubble.width / 2 !== 560)
    failures.push('annotation bubble is not centred on the line')
  const high = { ...toast, y: 30 }
  const flipped = annotationLayout({
    ...base,
    anchor: annotationAnchor(high, 'top'),
    target: high,
    edge: 'top',
  })
  if (flipped.side !== 'bottom' || flipped.bubble.y < high.y + high.height + 8)
    failures.push('annotation did not flip below a target at the top of the shot')
  const edge = { x: 1080, y: 500, width: 100, height: 48 }
  const slid = annotationLayout({
    ...base,
    anchor: annotationAnchor(edge, 'top'),
    target: edge,
    edge: 'top',
  })
  if (slid.bubble.x + slid.bubble.width > 1190 || slid.line.x1 !== 1130)
    failures.push('annotation bubble left the shot, or its line left the anchor, near the edge')
  const inner = annotationLayout({
    ...base,
    anchor: annotationAnchor(toast, 'top', { x: 20, y: 24 }),
    target: toast,
    edge: 'top',
  })
  if (inner.bubble.y + inner.bubble.height > toast.y - 8)
    failures.push('annotation bubble covers its target')
  const corner = { x: 1170, y: 500, width: 20, height: 48 }
  let threw = false
  try {
    annotationLayout({
      ...base,
      anchor: annotationAnchor(corner, 'top'),
      target: corner,
      edge: 'top',
    })
  } catch {
    threw = true
  }
  if (!threw) failures.push('annotation line met the bubble inside its rounded corner')
  if (annotationScale(1200, 2) !== 1200 / 3840)
    failures.push('annotation sizes are not counter-scaled by the zoom')
}
// pr: how a scene fares between base and head, and the comment that says so.
{
  const ok = (id: string): ManifestScene => ({ id, title: id, kind: 'scene', status: 'ok', file: `${id}.mp4` })
  const failed: ManifestScene = { id: 'x', title: 'x', kind: 'scene', status: 'failed', error: 'no button' }
  const skipped: ManifestScene = { id: 'x', title: 'x', kind: 'scene', status: 'skipped' }
  const cases: [string, ReturnType<typeof classify>][] = [
    [classify(ok('a'), ok('a'), true), 'unchanged'],
    [classify(ok('a'), ok('a'), false), 'changed'],
    [classify(undefined, ok('a')), 'new'],
    [classify(failed, ok('a')), 'new'],
    [classify(ok('a'), undefined), 'removed'],
    [classify(ok('a'), skipped), 'removed'],
    [classify(ok('a'), failed, true), 'broken'],
    [classify(undefined, failed), 'broken'],
    [classify(skipped, skipped), 'skipped'],
  ]
  cases.forEach(([got, want], i) => {
    if (got !== want) failures.push(`classify case ${i}: ${got}, expected ${want}`)
  })
  const rows = [
    { id: 'same', title: 'Same', status: 'unchanged' as const },
    { id: 'menu', title: 'Menu', status: 'changed' as const, video: 'menu.compare.mp4', gif: 'menu.compare.gif', seconds: 6.2, baseSeconds: 5.1 },
    { id: 'gone', title: 'Gone', status: 'broken' as const, error: 'locator not found', image: 'gone.failed.png' },
  ]
  const comment = prComment(rows, { mediaUrl: 'https://example.test/pr-1/', sha: 'abcdef123' })
  const want = [
    COMMENT_MARKER,
    '1 demo broke at `abcdef1`',
    '[![menu, before and after](https://example.test/pr-1/menu.compare.gif)](https://example.test/pr-1/menu.compare.mp4)',
    '5.1 s → 6.2 s',
    'locator not found',
    'https://example.test/pr-1/gone.failed.png',
    '1 scene unchanged',
  ]
  for (const part of want) if (!comment.includes(part)) failures.push(`prComment lacks ${JSON.stringify(part)}`)
  if (comment.indexOf('Gone') > comment.indexOf('Menu'))
    failures.push('prComment does not list broken scenes first')
  if (mediaLink('https://h.test/o/r/blob/m/pr-1/{file}?raw=true', 'a b.gif') !== 'https://h.test/o/r/blob/m/pr-1/a%20b.gif?raw=true')
    failures.push('mediaLink does not fill {file}')
  const noted = prComment(
    [{ id: 'menu', title: 'Menu', status: 'new' as const, note: 'Could not make this scene\'s video: boom' }],
    { baseNote: 'could not install the base branch' }
  )
  if (!noted.includes('could not install the base branch, so there is nothing to compare against') || !noted.includes('> Could not make'))
    failures.push('prComment does not show the base note or a row note')
  const quiet = prComment([rows[0]])
  if (!quiet.includes('every demo looks the same') || !quiet.includes('artifact'))
    failures.push('prComment without changes or media URL')
}
// init: how a project's app gets started, and how its dev dependencies get added.
{
  const dev = { dev: 'x' }
  const cases: [ReturnType<typeof guessApp>, string, string | undefined][] = [
    [guessApp({ scripts: dev, dependencies: { next: '15' } }, 'pnpm'), 'Next.js', "server: () => serve('pnpm dev', 'http://localhost:3000'),"],
    [guessApp({ scripts: { start: 'x' }, devDependencies: { astro: '5' } }, 'npm'), 'Astro', "server: () => serve('npm run start', 'http://localhost:4321'),"],
    [guessApp({ scripts: dev, devDependencies: { vite: '7' } }, 'npm'), 'Vite', undefined],
    [guessApp({ scripts: { start: 'node server.js' } }, 'npm'), 'the "start" script', "server: () => serve('npm run start'), // records the first local URL it prints"],
    [guessApp({}, 'npm', true), 'a plain index.html', "server: () => serveFolder('.'),"],
    [guessApp({ devDependencies: { next: '15' } }, 'npm'), 'no dev server', "server: 'http://localhost:3000', // your app's URL"],
  ]
  cases.forEach(([got, name, server], i) => {
    if (got.name !== name || got.server !== server) failures.push(`guessApp case ${i}: ${JSON.stringify(got)}`)
  })
  if (!configWithServer("server: () => serveFolder('.'),").startsWith("import { defineConfig, serveFolder } from"))
    failures.push('configWithServer does not import the helper it uses')
  if (addDevCommand('bun', ['evertake'], '/nowhere').join(' ') !== 'bun add -d --exact evertake')
    failures.push('addDevCommand for bun')
}
// init puts the skill where each agent looks: Claude Code in .claude, Codex and Gemini CLI in .agents. Runs the built CLI.
{
  const dir = mkdtempSync(join(tmpdir(), 'evertake-init-'))
  writeFileSync(join(dir, 'package.json'), '{}')
  execFileSync(process.execPath, [join(import.meta.dirname, '../bin/evertake.mjs'), 'init', '--skip-install'], { cwd: dir })
  const skill = readFileSync('skills/record-ui-demo/SKILL.md', 'utf8')
  for (const folder of ['.claude', '.agents']) {
    const file = join(dir, folder, 'skills/record-ui-demo/SKILL.md')
    if (!existsSync(file) || readFileSync(file, 'utf8') !== skill) failures.push(`init did not put the skill in ${folder}/skills`)
  }
  rmSync(dir, { recursive: true })
}
// The cursor stays in a moving shot: held at its edge with room for the arrow, but never pushed off its target.
{
  const wide = { left: 0, top: 0, right: 1000, bottom: 600 }
  const close = { left: 100, top: 100, right: 600, bottom: 400 }
  const at = { x: 500, y: 300 }
  const keep = (x: number, y: number, target = at, last = at) => {
    const p = keepCursorIn({ x, y }, close, { shot: wide, at: last }, { shot: close, at: target })
    return `${p.x},${p.y}`
  }
  const cases = [
    [keep(300, 200), '300,200'],
    [keep(900, 50), '574,100'],
    [keep(20, 500), '100,374'],
    [keep(595, 200, { x: 595, y: 200 }), '595,200'],
  ]
  for (const [got, want] of cases) if (got !== want) failures.push(`keepCursorIn: ${got}, want ${want}`)
}
// Shortcuts: what the page gets, what the caps say, and how long they stay.
{
  const combos: [string, string, string][] = [
    // combination, keys pressed, caps shown
    ['Meta+K', 'Meta k', '⌘ K'],
    ['cmd+shift+p', 'Meta Shift p', '⌘ ⇧ P'],
    ['Ctrl+Shift+P', 'Control Shift p', 'Ctrl Shift P'],
    ['Mod+Enter', 'Control Enter', 'Ctrl Enter'],
    ['Meta++', 'Meta +', '⌘ +'],
    ['+', '+', '+'],
    ['Esc', 'Escape', 'Esc'],
    ['ArrowDown', 'ArrowDown', '↓'],
    ['?', '?', '?'],
  ]
  for (const [combo, keys, caps] of combos) {
    const got = parseKeys(combo, 'linux')
    if (got.join(' ') !== keys) failures.push(`parseKeys(${combo}) = ${got.join(' ')}, want ${keys}`)
    if (keyCaps(got).join(' ') !== caps) failures.push(`keyCaps(${combo}) = ${keyCaps(got).join(' ')}, want ${caps}`)
  }
  if (parseKeys('Mod+K', 'darwin')[0] !== 'Meta') failures.push('parseKeys: Mod is not Meta on a Mac')
  try {
    parseKeys('Meta+')
    failures.push('parseKeys accepts "Meta+"')
  } catch {}
  const press = (cap: string, start: number) => ({ caps: [cap], start, down: start + 0.3, up: start + 0.4 })
  const cues = keyCues([press('A', 0), press('A', 1), press('B', 2), press('B', 5)], 6)
  const got = cues.map(c => `${c.caps} ${c.start}-${c.end.toFixed(1)} x${c.presses.length}`).join(', ')
  if (got !== 'A 0-2.0 x2, B 2-3.4 x1, B 5-6.0 x1') failures.push(`keyCues: ${got}`)
  if (keyStripHeight({ width: 1920, height: 1200 }) !== 144 || keyStripHeight({ width: 853, height: 481 }) % 2)
    failures.push('keyStripHeight')
}
// Frames: the window fits the stage inside the padding, centred, the content keeps its aspect and even size.
{
  const even = (n: number) => Math.round(n / 2) * 2
  const pages = [
    [1440, 900, 1920, 108],
    [405, 720, 1080, 0],
    [1200, 1200, 2160, 0],
    [1440, 900, 960, 108],
  ] as const
  for (const style of ['studio', 'browser', 'bare'] as const)
    for (const [vw, vh, width, band] of pages) {
      const heightOf = (w: number) => even((w * vh) / vw) + (band ? even((band * w) / vw) : 0)
      const stage = { width, height: heightOf(width) }
      const { window: win, content, bar, border } = frameLayout(style, stage, heightOf)
      const name = `frame ${style} ${vw}x${vh}@${width}`
      if (content.width % 2 || content.height % 2) failures.push(`${name}: odd content size`)
      if (content.height !== heightOf(content.width)) failures.push(`${name}: content height off its width`)
      if (win.x < 16 || win.y < 16 || win.x + win.width > stage.width - 16 || win.y + win.height > stage.height - 16)
        failures.push(`${name}: window touches the edge`)
      if (Math.abs(win.x - (stage.width - win.x - win.width)) > 1 || Math.abs(win.y - (stage.height - win.y - win.height)) > 1)
        failures.push(`${name}: window not centred`)
      if (content.y !== win.y + border + bar || win.height !== content.height + 2 * border + bar)
        failures.push(`${name}: chrome and content don't add up`)
      if (content.width < stage.width * 0.7) failures.push(`${name}: content only ${content.width} of ${stage.width}`)
    }
  if (resolveFrame(undefined) || resolveFrame(false) || resolveFrame('none')) failures.push('resolveFrame: none')
  if (resolveFrame('bare')?.theme !== 'dark' || resolveFrame({})?.style !== 'studio' || resolveFrame('studio')?.theme !== 'light')
    failures.push('resolveFrame defaults')
  try {
    resolveFrame('glass' as 'studio')
    failures.push('resolveFrame accepts an unknown name')
  } catch {}
  const addresses: [string, string][] = [
    ['http://localhost:5173/', 'localhost:5173'],
    ['https://app.example.com/settings?tab=2#x', 'app.example.com/settings'],
    ['about:blank', ''],
  ]
  for (const [url, want] of addresses)
    if (barAddress(url) !== want) failures.push(`barAddress(${url}) = ${barAddress(url)}`)
}
// The stepped clock: whole frames for each wait, no drift across many short waits.
if (framesFor(0, 0, 500, 60) !== 30) failures.push('framesFor: 500 ms is not 30 frames at 60 fps')
{
  let frame = 0
  let elapsed = 0
  for (let i = 0; i < 100; i += 1) {
    frame += framesFor(frame, elapsed, 18, 60)
    elapsed += 18
  }
  if (frame !== 108) failures.push(`framesFor drifted: 100 × 18 ms filmed ${frame} frames, not 108`)
}
// A resting shot is rendered by itself: on whole pixels of the video, less than one from where it was, inside the page.
for (const zoom of [1, 1.2, 1.44, 1.73, 2.6])
  for (const [cx, cy] of [[0.5, 0.5], [0.31, 0.77], [0, 0], [1, 1]] as const) {
    const view = { width: 1440, height: 900 }
    const inside = (c: number) => Math.min(1 - 0.5 / zoom, Math.max(0.5 / zoom, c))
    const shot = onPixels({ zoom, cx: inside(cx), cy: inside(cy) }, 960, view)
    const { left, top, right, bottom } = shotRect(shot, view)
    const px = (value: number) => (value * zoom * 960) / 1440
    const off = Math.max(...[px(left), px(top)].map(value => Math.abs(value - Math.round(value))))
    const moved = Math.max(Math.abs(shot.cx - inside(cx)) * 960, Math.abs(shot.cy - inside(cy)) * 600) * zoom
    if (off > 1e-6 || moved > 1 || left < -1e-6 || top < -1e-6 || right > 1440 + 1e-6 || bottom > 900 + 1e-6)
      failures.push(`onPixels: zoom ${zoom} at ${cx}, ${cy} is ${off.toFixed(3)} px off, moved ${moved.toFixed(2)} px`)
  }
if (!held(2, 1.01, 60, 'format=gray').startsWith('[2:v]format=gray,loop=loop=61:')) failures.push('held: a still ends early')
// The page clock, against a fake window: paused, only advance() moves it, timers fire in order at their own
// moment, intervals repeat, animation frames get the frame's time and running animations move on with it.
{
  let real = 1000
  const realTimers: (() => void)[] = []
  const animation = { playState: 'running', currentTime: 0 as unknown, playbackRate: 2 }
  const win = {
    performance: { now: () => real },
    Date,
    setTimeout: (fn: () => void) => realTimers.push(fn),
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => undefined,
    document: { getAnimations: () => [animation] },
    visualViewport: { pageLeft: 0, pageTop: 40 },
  } as unknown as ClockWindow
  installClock(win)
  const clock = win.__demoClock!
  clock.pause()
  real += 5000
  const log: string[] = []
  win.setTimeout(() => log.push(`b@${win.performance.now()}`), 20)
  win.setTimeout(() => log.push(`a@${win.performance.now()}`), 10)
  const every = win.setInterval(() => log.push(`i@${win.performance.now()}`), 15)
  win.requestAnimationFrame(time => log.push(`raf@${time}`))
  const offset = clock.advance(32)
  win.clearInterval(every)
  clock.advance(32)
  const want = 'a@1010 i@1015 b@1020 i@1030 raf@1032'
  if (log.join(' ') !== want) failures.push(`clock fired "${log.join(' ')}", not "${want}"`)
  if (clock.now() !== 1064) failures.push(`paused clock read ${clock.now()} after 64 ms, not 1064`)
  if (animation.currentTime !== 128) failures.push('clock did not move a running animation on at its rate')
  if (offset.y !== 40) failures.push('clock.advance lost the page offset')
  // A page at rest isn't filmed again, so whatever may change its look has to count.
  if (!offset.busy) failures.push('clock.advance called a page at rest while its timers fired')
  animation.playState = 'finished'
  if (clock.advance(16).busy) failures.push('clock.advance found something going on in a page at rest')
  win.setTimeout(() => undefined, 5)
  if (!clock.advance(16).busy || clock.advance(16).busy) failures.push('clock.advance: a timer makes one frame busy')
  win.requestAnimationFrame(() => undefined)
  if (!clock.advance(16).busy) failures.push('clock.advance: an animation frame makes a frame busy')
  animation.playState = 'running'
  if (!clock.advance(16).busy) failures.push('clock.advance: a running animation makes a frame busy')
  for (const fire of realTimers) fire()
  if (log.length !== 5) failures.push('a real timer fired while the clock was paused')
}
// The page's frozen timeline (at 900 here) is read, and an animation's start on it written, on the page's clock.
{
  const Timeline = class { get currentTime() { return 900 } }
  const Animation = class {
    raw: unknown = null
    timeline: unknown
    constructor(timeline: unknown) { this.timeline = timeline }
    get startTime() { return this.raw }
    set startTime(time) { this.raw = time }
  }
  const [timeline, other] = [new Timeline(), new Timeline()]
  const win = {
    performance: { now: () => 1000 }, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined,
    document: { timeline }, Animation, AnimationTimeline: Timeline,
  } as unknown as ClockWindow
  installClock(win)
  const [animation, elsewhere] = [new Animation(timeline), new Animation(other)]
  if (timeline.currentTime !== 900) failures.push('clock moved the timeline while time was real')
  win.__demoClock!.pause()
  win.__demoClock!.advance(500)
  animation.startTime = elsewhere.startTime = win.performance.now()
  if (animation.raw !== 900 || animation.startTime !== 1500 || timeline.currentTime !== 1500)
    failures.push('clock: a start time set to now is not now on the frozen timeline')
  if (elsewhere.raw !== 1500 || other.currentTime !== 900) failures.push('clock moved a timeline that is not frozen')
  animation.startTime = null
  if (animation.startTime !== null) failures.push('clock: a start time of null has to stay null')
}
// Two runs at once each have a folder; what a run that has ended left is removed.
{
  const root = mkdtempSync(join(tmpdir(), 'evertake-runs-'))
  const ended = spawnSync(process.execPath, ['-e', '']).pid
  const [left, other, mine] = [ended, process.ppid, process.pid].map(pid => runFolder(root, pid))
  writeFileSync(join(mine, 'old.jpg'), '')
  if (runFolder(root) !== mine || existsSync(join(mine, 'old.jpg'))) failures.push('runFolder kept an old frame')
  if (other === mine || !existsSync(other)) failures.push('runFolder took the folder of a run that is still going')
  if (existsSync(left)) failures.push('runFolder left the folder of a run that has ended')
  rmSync(root, { recursive: true })
}
// Launch: the full Chromium (the headless shell hangs on screenshots on some Macs), no GPU.
{
  const options = launchOptions({})
  if (options.channel !== 'chromium') failures.push('launchOptions went back to the headless shell')
  if (!options.args.includes('--disable-gpu'))
    failures.push('launchOptions turned the GPU back on (frames differ run to run on a busy Mac)')
  if (!options.args.includes('--enable-unsafe-swiftshader')) failures.push('launchOptions: no WebGL without a GPU')
  if (launchOptions({}, false, true).args.includes('--disable-gpu')) failures.push('launchOptions: gpu left the GPU off')
  // The slowed clock films in real time, which a page that draws as fast as it can would starve.
  if (!options.args.includes('--disable-frame-rate-limit') || launchOptions({}, true).args.includes('--disable-frame-rate-limit'))
    failures.push('launchOptions: only the stepped clock goes without a frame rate limit')
  if (options.args.includes('--disable-smooth-scrolling'))
    failures.push("launchOptions turned off smooth scrolling (a page's own smooth scroll would jump in one frame)")
  if (launchOptions({ CHROMIUM_PATH: '/x/chrome' }).executablePath !== '/x/chrome')
    failures.push('launchOptions ignored CHROMIUM_PATH')
}
// Click sound: off by default; the silence before a sound is cut and its first peak lands on the press.
{
  if (resolveClickSound() || resolveClickSound(false)) failures.push('the click sound is on by default')
  if (soundTrack({ clicks: [1], sounds: { snap: 'snap.wav' }, cues: [] }, 2, '/nowhere/x.wav', 1).output.length)
    failures.push('soundTrack adds audio when nothing sounds')
  if (resolveClickSound('a.wav')?.file !== 'a.wav' || resolveClickSound(true)?.volume !== 0.5)
    failures.push('resolveClickSound defaults')
  for (const volume of [0, 1.5, Number.NaN])
    try {
      resolveClickSound({ volume })
      failures.push(`resolveClickSound accepts volume ${volume}`)
    } catch {}
  // A recording: 100 ms of faint noise, the press, and a louder release 80 ms later.
  const click = builtInClick()
  const recording = new Float32Array(SOUND_RATE / 2).map((_, i) => (i % 2 ? 0.0005 : -0.0005))
  click.forEach((value, i) => {
    recording[4800 + i] += value * 0.3
    recording[8640 + i] += value * 0.5
  })
  const loudestAt = (samples: Float32Array, from: number, to: number) => {
    let at = from
    for (let i = from; i < to; i += 1) if (Math.abs(samples[i]) > Math.abs(samples[at])) at = i
    return at
  }
  const sound = alignSound(recording, 0.5)
  if (sound.peak > SOUND_RATE * 0.01) failures.push(`alignSound left ${sound.peak} samples before the first peak`)
  if (sound.peak !== loudestAt(sound.samples, 0, 1000)) failures.push('alignSound missed the press for the release')
  if (Math.abs(sound.samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0) - 0.5) > 1e-6)
    failures.push('alignSound does not set the peak level')
  const track = mixSounds([0, 0.5, 1.99].map(time => ({ time, sound })), 2)
  if (track.length !== 2 * SOUND_RATE) failures.push('mixSounds changed the length')
  if (loudestAt(track, 23_000, 25_000) !== 24_000) failures.push('mixSounds put the first peak off the press')
  if (toWav(track).length !== 44 + track.length * 2) failures.push('toWav length')
  try {
    alignSound(new Float32Array(100), 0.5)
    failures.push('alignSound accepts silence')
  } catch {}
  if (mergeClicks([1, 3], [1.02, 2, 3.5]).join() !== '1,2,3,3.5') failures.push('mergeClicks')
}
// Named sounds: each built-in is the same every time, clean at both ends and has its first peak near its start; a wrong
// name or option is refused; sounds on top of each other stay under full scale, and what is quiet stays as it was.
{
  const refused = (what: string, call: () => unknown, message: RegExp) => {
    try {
      call()
      failures.push(`sounds: ${what} is accepted`)
    } catch (error) {
      if (!message.test(String(error))) failures.push(`sounds: ${what}: ${error}`)
    }
  }
  const loudest = (samples: Float32Array) => samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  for (const [name, { level, make }] of Object.entries(SOUND_EFFECTS)) {
    const { samples, volume } = loadSound(name)
    if (volume !== level) failures.push(`sound ${name} plays at ${volume}, not at its own level ${level}`)
    const again = make(SOUND_RATE)
    if (!samples.every((value, i) => value === again[i])) failures.push(`sound ${name} differs between runs`)
    if (samples.some(Number.isNaN)) failures.push(`sound ${name} has holes`)
    const { samples: ready, peak } = alignSound(samples, volume, SOUND_RATE, Infinity)
    if (Math.abs(loudest(ready) - volume) > 1e-6) failures.push(`sound ${name}: level ${loudest(ready)}`)
    if (peak > SOUND_RATE * 0.1) failures.push(`sound ${name}: first peak after ${peak} samples`)
    if (Math.abs(ready[ready.length - 1]) > 0.03 * volume) failures.push(`sound ${name} is cut off`)
  }
  // A swell keeps its beginning; only a click's lead-in is cut short.
  const swell = Float32Array.from({ length: 4800 }, (_, i) => (i / 4800) * Math.sin(i / 5))
  if (alignSound(swell, 0.5, SOUND_RATE, Infinity).peak < 1000) failures.push('alignSound cut the start of a swell')
  refused('a wrong name', () => checkSound('thnuk', {}, { snap: 'snap.wav' }), /no sound "thnuk".*thunk.*snap/)
  refused('a name from Object', () => loadSound('toString'), /no sound/)
  refused('a sound without a file', () => loadSound('snap', { snap: { volume: 0.3 } }), /has no file/)
  refused('a missing file', () => loadSound('snap', { snap: '/nowhere/snap.wav' }), /no file/)
  for (const options of [{ volume: 0 }, { volume: 2 }, { delay: -1 }, { delay: NaN }, { pitch: 0 }])
    refused(JSON.stringify(options), () => checkSound('thunk', options), /sound "thunk"/)
  if (loadSound('thunk', { thunk: { volume: 0.2 } }).volume !== 0.2) failures.push('sounds: a level for a built-in one')
  if (repitch(new Float32Array(1000), 2).length !== 500) failures.push('repitch length')
  // Ten at once, a second after a quiet one.
  const sound = alignSound(SOUND_EFFECTS.thunk.make(SOUND_RATE), 0.5, SOUND_RATE, Infinity)
  const pile = mixSounds([0.1, ...Array.from({ length: 10 }, (_, i) => 1.5 + i * 0.0005)].map(time => ({ time, sound })), 3)
  const limited = limit(pile)
  if (!(loudest(pile) > 1) || loudest(limited) > 0.8901) failures.push(`limit: ${loudest(pile)} to ${loudest(limited)}`)
  if (!limited.subarray(0, SOUND_RATE).every((value, i) => value === pile[i])) failures.push('limit changed a quiet sound')
  const cue = (name: string, time: number) => ({ name, time })
  const merged = mergeCues([cue('thunk', 1)], [cue('thunk', 1.05), cue('metal', 1.05), cue('thunk', 2)])
  if (merged.map(({ name, time }) => name + time).join() !== 'thunk1,metal1.05,thunk2') failures.push('mergeCues')
}
// Looks: every one lays out in every format with its captions clear of the window, and the page fills the window.
{
  const inside = (box: Box, stage: { width: number; height: number }) =>
    box.x >= 0 && box.y >= 0 && box.x + box.width <= stage.width && box.y + box.height <= stage.height
  const apart = (a: Box, b: Box) =>
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
  /** A window with the frame its look draws round it. */
  const framed = ({ x, y, width, height }: Box, by: number) => ({ x: x - by, y: y - by, width: width + by * 2, height: height + by * 2 })
  if (!LOOKS[DEFAULT_LOOK]) failures.push('the default look is missing')
  for (const [name, look] of Object.entries(LOOKS))
    for (const format of Object.keys(STAGES) as Format[]) {
      const at = `look ${name} ${format}`
      const { window, captions, outset = 0 } = look.formats[format]
      if (!inside(window, STAGES[format]) || !inside(captions, STAGES[format])) failures.push(`${at}: off the stage`)
      if (!apart(framed(window, outset), captions)) failures.push(`${at}: captions over the window`)
      const page = lookPage(look, format)
      const layout = lookLayout(look, page, STAGES[format].width, true, format)
      if (layout.content.width !== window.width || layout.content.height !== window.height)
        failures.push(`${at}: the page does not fill the window`)
      const half = lookLayout(look, page, STAGES[format].width / 2, true, format)
      if ([half.size, half.content, half.captions!].some(box => box.width % 2 || box.height % 2))
        failures.push(`${at}: odd sizes in a preview`)
      // Nothing to say: the window goes to the middle, with all its corners.
      const bare = lookLayout(look, page, STAGES[format].width, false, format)
      if (bare.captions || Math.abs(bare.content.x * 2 + bare.content.width - STAGES[format].width) > 2 || bare.corners.includes(' '))
        failures.push(`${at}: no captions, and the window is not centred`)
    }
  // Comparisons: both windows keep the page's shape and stay clear of each other, the words and the captions.
  for (const [name, look] of Object.entries(LOOKS))
    for (const format of Object.keys(STAGES) as Format[])
      for (const ratio of [0.6, 4 / 3, 1.6])
        for (const [captions, headline, codeLines] of [[true, false, 5], [true, true, 0], [false, true, 0]] as const) {
          const at = `pair ${name} ${format} ${ratio.toFixed(2)} ${captions ? 'captions' : 'bare'} ${codeLines}`
          const pair = pairLayout(look, { format, width: STAGES[format].width, ratio, captions, headline, codeLines })
          const boxes = [...pair.windows, ...pair.notes, pair.headline, pair.captions].filter(box => box !== undefined)
          if (!boxes.every(box => inside(box, { width: STAGES[format].width + 1, height: STAGES[format].height + 1 })))
            failures.push(`${at}: off the stage`)
          // A frame round the windows: 16 px clear of the words, clear of the other frame, and on the stage.
          const { outset = 0 } = look.formats[format]
          const [one, two] = pair.windows.map(box => framed(box, outset))
          const words = [...pair.notes, pair.headline].filter(box => box !== undefined).map(box => framed(box, 16))
          if (outset && (!apart(one!, framed(two!, 8)) || words.some(box => !apart(one!, box) || !apart(two!, box))))
            failures.push(`${at}: the frame is too close to a label or the other frame`)
          if (outset && ![one!, two!].every(box => inside(box, STAGES[format]) && (!pair.captions || apart(box, pair.captions))))
            failures.push(`${at}: the frame is off the stage or over the captions`)
          // Even pixels may overlap by one.
          const shrunk = boxes.map(box => ({ x: box.x + 1, y: box.y + 1, width: box.width - 2, height: box.height - 2 }))
          if (shrunk.some((a, i) => shrunk.some((b, j) => i < j && !apart(a, b)))) failures.push(`${at}: boxes overlap`)
          if (pair.windows.some(box => box.width % 2 || box.height % 2 || Math.abs(box.width / box.height - ratio) > 0.02))
            failures.push(`${at}: a window is not the page's shape`)
        }
  // A page of its own shape keeps it.
  // A page width of the project's own: same window and captions, larger UI; the other formats keep theirs.
  const narrow = resolveLook({ name: 'graphite', page: { square: 700 } }, LOOKS, 'square').look
  if (lookPage(narrow, 'square').width !== 700 || lookPage(narrow, 'wide').width !== LOOKS.graphite!.formats.wide.page)
    failures.push('look page: { square } did not set the square page alone')
  const windowOf = (look: typeof narrow) => JSON.stringify(lookLayout(look, lookPage(look, 'square'), 1440, true, 'square').content)
  if (windowOf(narrow) !== windowOf(LOOKS.graphite!)) failures.push('a narrower page moved the window')
  for (const page of [0, 99.5, NaN, { round: 700 } as object])
    try {
      resolveLook({ name: 'graphite', page }, LOOKS)
      failures.push(`resolveLook accepts page ${JSON.stringify(page)}`)
    } catch {
      // refused, as it should be
    }
  for (const number of [-1, 100, 1.5, NaN])
    try {
      resolveLook({ name: 'block', number }, LOOKS)
      failures.push(`resolveLook accepts number ${number}`)
    } catch {
      // refused, as it should be
    }
  if (resolveLook({ name: 'block', number: 7 }, LOOKS).number !== 7) failures.push('look number')
  // A look's old name still works, unless the project has its own look by that name.
  if (resolveLook({ name: 'glass', accent: '#123456' }, LOOKS).look !== LOOKS.edge) failures.push('look: the old name glass')
  if (resolveLook('aura', LOOKS).look !== LOOKS.daylight || resolveLook('night', LOOKS).look !== LOOKS.backlight)
    failures.push('look: the old names aura and night')
  if (resolveLook('glass', { ...LOOKS, glass: LOOKS.graphite! }).look !== LOOKS.graphite) failures.push("look: a project's own glass")
  // Words beside the window keep their room in a comparison; words over or under it leave the windows the full width.
  for (const name of ['split', 'steps', 'chat']) {
    const pair = pairLayout(LOOKS[name]!, { format: 'wide', width: 1920, ratio: 1.6, captions: true, headline: false, codeLines: 0 })
    if (pair.windows.some(box => !apart(box, LOOKS[name]!.formats.wide.captions))) failures.push(`pair ${name}: a window is over the words`)
  }
  // The machine looks take the accent for their cursor.
  for (const { cursor } of [LOOKS.block!, LOOKS.edge!])
    if (typeof cursor !== 'function' || cursor('#123456').color !== '#123456') failures.push('a look cursor ignores the accent')
  const own = lookLayout(LOOKS.daylight!, { width: 1000, height: 1000 }, 1920, true, 'wide').content
  if (own.width !== own.height) failures.push('lookLayout stretched a square page')
  if (formatOf({ width: 1440, height: 900 }) !== 'wide' || formatOf({ width: 405, height: 720 }) !== 'tall')
    failures.push('formatOf')
  for (const name of ['nope', 'constructor'])
    try {
      resolveLook(name, LOOKS)
      failures.push(`resolveLook accepts "${name}"`)
    } catch {}
  // The opening caption is in place on frame one, a later one enters, leaves by its end, and the last one stays.
  const cues = [
    { start: 0, end: 2, title: 'a' },
    { start: 2, end: 4, title: 'b' },
    { start: 5, end: 8, title: 'c' },
  ]
  const at = (t: number, list = false) => captionState(cues, t, { end: 8, settle: 600, list })
  if (at(0).since !== 600 || at(0).opacity !== 1) failures.push('captionState: the opening caption is not in place')
  if (at(2.1).index !== 1 || at(2.1).since !== 100) failures.push('captionState: entrance')
  if (at(3.9).opacity !== 0.5 || at(4.5).index !== -1) failures.push('captionState: exit')
  if (at(7.99).opacity !== 1 || at(8).index !== 2) failures.push('captionState: the last caption left')
  const list = at(6.5, true)
  if (list.done!.join() !== '1,1,0.5' || list.on!.join() !== '0,0,1') failures.push(`captionState list: ${JSON.stringify(list)}`)
}

// The cursor: every pointer and press builds a script that parses; names go in as data; wrong names fail.
{
  for (const style of CURSOR_STYLES)
    for (const click of CLICK_EFFECTS) new Function(cursorScript('ease', { style, click, name: '</script>`${1}' }))
  if (resolveCursor().style !== 'arrow' || resolveCursor('touch').click !== 'ring') failures.push('resolveCursor defaults')
  if (resolveCursor({ size: 'large' }).size !== 1.5 || resolveCursor({ size: '2' as never }).size !== 2 || resolveCursor().size !== 1)
    failures.push('resolveCursor sizes')
  for (const bad of [{ size: 'giant' }, { size: 0 }, { size: 9 }, { size: 'toString' }, { style: 'hand' }, { click: 'boom' }])
    try {
      resolveCursor(bad as never)
      failures.push(`resolveCursor accepts ${JSON.stringify(bad)}`)
    } catch {}
  try {
    cursorScript('ease', { avatar: 'me.txt' })
    failures.push('cursorScript accepts a text file as a picture')
  } catch {}
}
{
  // Which page videos get a copy that seeks quickly, and the colours it names.
  const packets = Array.from({ length: 240 }, (_, i) => ({ flags: i ? '__' : 'K_', pts_time: (Math.round((i * 1000) / 30) / 1000).toFixed(6) }))
  const video = { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, pix_fmt: 'yuv420p' }
  const named = { color_space: 'bt709', color_transfer: 'bt709', color_primaries: 'bt709' }
  const colors = (change: object, over: { flags: string; pts_time?: string }[] = packets) => copyColors({ streams: [{ ...video, ...change }], packets: over, format: {} })?.length
  const cases: [string, number | undefined, number | undefined][] = [
    ['H.264', colors({}), 0],
    ['VP8', colors({ codec_name: 'vp8' }), 0],
    ['VP9 without colours', colors({ codec_name: 'vp9' }), 2],
    ['VP9 with its colours', colors({ codec_name: 'vp9', ...named }), 0],
    ['VP9 with some of them', colors({ codec_name: 'vp9', color_space: 'bt709' }), undefined],
    ['VP9 in full range', colors({ codec_name: 'vp9', color_range: 'pc' }), undefined],
    ['HEVC', colors({ codec_name: 'hevc' }), undefined],
    ['10 bits', colors({ pix_fmt: 'yuv420p10le' }), undefined],
    ['transparency', colors({ codec_name: 'vp9', tags: { ALPHA_MODE: '1' } }), undefined],
    ['a turned video', colors({ side_data_list: [{ rotation: 90 }] }), undefined],
    ['only key frames', colors({}, packets.map(() => ({ flags: 'K_' }))), undefined],
    ['a key frame every 5', colors({}, packets.map((packet, i) => ({ ...packet, flags: i % 5 ? '__' : 'K_' }))), 0],
    ['uneven frames', colors({}, packets.map((packet, i) => (i === 9 ? { ...packet, pts_time: '0.310000' } : packet))), undefined],
    ['ten minutes', colors({}, Array.from({ length: 18_000 }, () => ({ flags: '__' }))), undefined],
    ['sound alone', copyColors({ streams: [], packets: [], format: {} })?.length, undefined],
  ]
  for (const [what, got, want] of cases) if (got !== want) failures.push(`copyColors, ${what}: ${got}, not ${want}`)
  if (String([rangeOf('bytes=0-'), rangeOf('bytes=5-9'), rangeOf('bytes=-5'), rangeOf(undefined)]) !== '0,,5,9,,') failures.push('rangeOf')
}
if (failures.length) {
  console.error(failures.map(f => `✗ ${f}`).join('\n'))
  process.exit(1)
}
console.log(
  `✓ motion: ${DEFAULT_MOTION.ease.id}, ${DEFAULT_MOTION.seconds} s; legs point to point; zoom and pan in step; ffmpeg camera matches; reveal margin and stop; caption reading time, SRT, band and comparison phases; draft storyboard and checks; capture scale; stepped clock; keyboard shortcuts; annotation layout; pr classify and comment; init app guess and skill folders; chromium launch; frame layout; click sound; looks; cursor; movement styles; video copies`
)
