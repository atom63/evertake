# evertake

## 0.1.0-beta.10

### Patch Changes

- eaca4fe: `d.path(t => ({ x, y, down }), seconds)` takes the cursor along a path of your own, one point a frame, to hold something the page animates.
- eaca4fe: Pages in an `<iframe>` of the page's own origin move with its clock: their animations no longer stand still, and their timers keep the video's time. Remove any workaround that calls an iframe's `__demoClock.advance()` yourself, or it runs at twice the speed.
- 61f7246: A page with an iframe shows one cursor: none stays behind in the iframe when the cursor leaves it, and a press in an iframe makes its click sound.
- be668f7: The README also gives the frame rates and recording times measured on an M4 Mac mini.
- eaca4fe: Two runs of the same scene at once no longer mix their frames: each run films into a folder of its own in `workDir`.
- eaca4fe: View transitions (`document.startViewTransition()`) can be filmed on the stepped clock, with `viewTransitions: true` in the config. Without it a scene that starts one fails at once and says so, instead of hanging for minutes.

## 0.1.0-beta.9

### Minor Changes

- 8ebf61f: Softer sounds for transitions, in two sets: `felt`, a muffled piano key, and `wood`, a marimba. Each has a small change
  (`felt`), the big one (`felt-big`), a step of a slider (`felt-step`) and the end (`felt-end`). Each built-in sound now has a
  level of its own in place of 0.5 for all, so `whoosh`, `thunk`, `metal`, `rattle` and `boot` play 4 to 16 dB quieter unless you
  set a `volume`. Your own files stay at 0.5, also under the name of a built-in one.

## 0.1.0-beta.8

### Patch Changes

- f33869a: Pages with videos film faster. Each frame seeks in every playing video, and a seek decodes everything since the last keyframe, 0.3 s a frame and more in a video encoded for the web. The page now gets a lossless copy of most videos in which every picture is a keyframe, so it shows the same pixels. Long videos, live streams and unusual kinds (10 bits, transparent, turned, HEVC, an uneven frame rate) play from the original, as before. So does every video with `gpu: true`.
  
  The new `pixelRatio: 1` in the config films a heavy WebGL page faster: it then draws a quarter of the pixels, for a softer canvas.
- 7e5c915: Videos on the page are filmed frame by frame, like everything else on it. They used to play on in real time while the page's clock stood still, so they ran too fast or jumped, and four times too fast with `clock: 'slowmo'`. This covers autoplaying and looping videos, ones the page scrubs, and ones drawn on a canvas or a WebGL texture. `serveFolder()` now answers range requests, which a browser needs to seek in a video.
  
  WebGL pages now also film without a GPU with older versions of Playwright. For a heavy one, the new `gpu: true` in the config draws it with the GPU.

## 0.1.0-beta.7

### Patch Changes

- 0c30583: The `glass` look is now called `edge`: the page runs edge to edge on black, with one line under it. It looks the same, and `glass` in a config or in `--look` still works.
- 9093395: Five new looks that set the words somewhere else, which makes sixteen:
  
  - `keynote`: white, the words large and centred above the page.
  - `split`: large words on your colour, the page across the line to a pale half.
  - `laptop`: the page on a laptop in a white photo studio, or on a phone in 9:16.
  - `chat`: the captions arrive as messages beside the page.
  - `chapters`: the captions are chapters on a progress bar.
  
  A look's `css` and `ground` now get `words`, true when the video has captions. In a list that scrolls (`steps` with many captions), the first and the last one no longer fade at the edge.
- 5db5fd5: Six new looks take the place of `aura` and `night`:
  
  - `daylight`, the new default: sun through a window on a pale wall in your colour.
  - `dusk`: an evening sky in your colour, bright where the caption is.
  - `paper` and `paper-dark`: curved sheets in your colour, one over the other, light or near black.
  - `graphite`: dark grey, the page a screen with a metal edge.
  - `backlight`: a dark room, light in your colour from behind the page.
  
  Videos with no look set, or with `aura`, now get `daylight`; `night` now gives `backlight`. Both old names still work in a config and in `--look`, but the videos look different.

## 0.1.0-beta.6

### Patch Changes

- d624bb6: The README opens with what evertake is for: your coding agent records the demo, and you post it.
- f3895eb: `evertake init` also puts the agent skill in `.agents/skills`, where Codex and Gemini CLI look for it. In a project that is already set up, upgrade evertake and run `npx evertake init` again to add it; your own files are kept.

## 0.1.0-beta.5

### Minor Changes

- 122701d: Sounds on the page's actions. The page asks for one where something happens, `window.evertake?.sound('thunk')`, or a scene
  does, `await d.sound('thunk')`, with an optional `volume`, `delay` and `pitch`. Its first peak lands on the frame that shows the
  action. `whoosh`, `thunk`, `metal`, `rattle` and `boot` are built in; `sounds: { snap: 'snap.wav' }` in the config adds
  your own. They are mixed with the click sound into one track, turned down where they would clip. A wrong name fails the
  scene. Videos without sounds are unchanged.
  
  With `clock: 'slowmo'`, the picture no longer falls behind the sound where a page is captured more than a thousand times a
  second of video. A click that leaves the page no longer stops such a recording for minutes.

### Patch Changes

- c60a080: Animations made with Motion no longer start seconds late in a recording. Any Web Animation whose `startTime` the page sets from `performance.now()` or an animation frame now starts on time.

## 0.1.0-beta.4

### Patch Changes

- 7514845: A page's own styles no longer change what evertake draws in it: the cursor, click effects, annotations, spec marks, a dragged file's chip and the list of a native select. A common reset, `svg { max-width: 100% }`, made the cursor vanish.
- 107122a: The page no longer scrolls while the camera moves, which made the zoom and the position look out of step. `focus()` and `frame()` scroll a target that is out of view in first, a scroll, a press and a key wait for the camera to land, and a camera move waits for a scroll the page does by itself, such as a smooth one after a click. What still overlaps is reported with its time.

## 0.1.0-beta.3

### Patch Changes

- 19c5bca: Scrolling to a target no longer judders or shows a strip at the top of the window. `reveal()` (and the `hover`, `click`, `type` and `drag` that use it) sent each scroll as six quick wheels and a pause, so the page jumped 240 px at a time; it now glides the whole way in one gesture, easing in and out with a little wheel each frame, and stops early when nothing scrolls. On the stepped clock Chromium also kept scrolling after the frame had read the page's offset, so the screenshot was taken above the page and the ground showed through at the window's top edge: each frame now waits for the scroll to land before it is filmed.
- 75ee0b0: A wheel scrolls what is under the cursor again. Since 0.1.0-beta.2, `reveal()` (and the `click`, `hover`, `type` and `drag` that use it) could scroll the page, or another panel, instead of the panel its target is in, in a preview or with the camera pushed in.

## 0.1.0-beta.2

### Minor Changes

- da49fc0: Two looks, and what a look can build on.
  
  - `block`: a graphite block on light grey, numbered captions and a red mark that crosses a ruler over the whole video.
  - `glass`: the page edge to edge on black with one line under it, for a video inside a dark page or a device.
  - Archivo ships with the package.
  - `look: { name: 'block', number: 3 }` shows that number in place of the captions' own.
  - For your own looks: `list: 'stack'` sets the captions in one place, `--time` runs 0 to 1 over the whole video, each
    caption has its number in `data-n`, `.captions[data-single]` marks a video with one caption, `outset` keeps a
    comparison's labels clear of a frame drawn round the window, and `cursor` can be a function of the accent.
- edbdadb: `evertake --draft` checks a scene in about 10 seconds, before it is recorded.
  
  - It plays the scene as the final will and films one frame in six. It prints each beat, writes a storyboard with the
    picture before and after each one, and lists what it measured to be wrong: a control cut off by the shot, a stretch
    where nothing moves, text too small for a phone, a page too narrow for its content, a video over 20 seconds.
  - A caption or an annotation now stays up for as long as it takes to read. When the script moves on sooner, the next beat
    waits and the run says by how much; before, it was only a warning.
  - The agent skill drafts until the scene is right and then records once.
  - `focus()` takes a selector, as `frame()` does.
  - `evertake sheet` works with an ffmpeg built without FreeType, such as Homebrew's.
- b333651: Recording takes less than half the time.
  
  - While the camera rests, only the part of the page in the shot is rendered, at its size in the video. A page at rest is
    not filmed again. Camera moves are cut on every core, and stills are decoded once.
  - Comparisons and captions are laid out several times faster.
  - Finals are encoded with x264 `fast` at CRF 17 instead of `slow` at CRF 18: the same measured quality in half the
    time, in a file about 17% larger.
  - The scene starts with the page's CSS transitions finished, so the first frames no longer depend on how fast the page
    loaded.
  - Runs of the same scenes in different styles or output folders can go side by side.
  - The GitHub Action keeps the base branch's videos for a day, so the next push to a pull request records only its own.

### Patch Changes

- 32afef2: Fixes from a review before the release.
  
  - Spec marks and the wheel wait for a held caption, like every other beat; marks came up during the caption before theirs.
  - An app with a strict Content-Security-Policy no longer strips the styles of the cursor, the click ring and the notes.
  - A caption too long for `aura` (16:9 and 1:1) or `night` (16:9) is set smaller or refused, not cut off after two lines.
  - A failure while a scene is encoded ends that scene, not the whole run.
- 1b71141: A click, a drag and typing reach a control that is still moving, such as a field in a dialog that slides in. They went where the control was when the cursor set off, so a short trip could miss it and the text was typed nowhere.
- 8cd9f77: A new README, with the commands, the config and the GitHub Action's inputs in `docs/`.
- 2aca0ca: README: distinct frames per second against other recorders.
- dfb215c: `evertake pr` reports a change as small as one recoloured button. It compared the two videos by their average over the whole picture, so a small change could be folded away as unchanged.
- 225a7a5: The source is about a tenth smaller with the same features and API: scenes and comparisons now share one ffmpeg graph, one way to draw in the page and one recording loop.

## 0.1.0-beta.1

### Minor Changes

- 2519802: Camera movement styles. `movement` in the config (or on a scene, or `--movement`) picks how the camera moves: `steady`
  (default), `glide`, `snap`, `follow` or `still`; `evertake movements` lists them, and `movements` takes your own. Each
  sets the curve, the length, how close the shots get, how long the camera stays and the room around a target.
  
  Scenes name their shots: `focus(target)` is `close`, `frame(parts)` is `medium`, and either takes `'medium'`, `'close'` or
  `'detail'`. A target too big for its shot gets a wider one, so it is never cut off. `frame(parts)` with no options used
  to zoom in as far as 2.4; it now stops at the style's `medium`. A press now waits for the camera to land. The default
  curve is a stronger ease-in-out (`EASE_IN_OUT_STRONG`), for camera, cursor and comparisons.
  
  A zoom by hand (`focus(target, 1.7)`, `frame(parts, { pad, max })`) still works, but `verifyMotion` now flags it: name the
  shot, or put the numbers in `movements`. `verifyMotion` accepts any curve that starts and lands at rest, not only
  symmetric ones.
- f5d6b7d: Optional click sound. `--click-sound`, or `clickSound: true` in the config, plays a click on every mouse press, its
  first peak on the frame that shows the press. `clickSound: 'click.wav'` or `{ file, volume }` uses your own sound;
  the silence it opens with is cut. The built-in click is computed, so the package ships no audio file. Off by default:
  videos then have no audio track, as before.
- bf7f1ca: Drag anything, drop files and show shortcuts. `d.dragTo(source, target)` moves a card, a list row or a canvas node, with
  native drag and drop or pointer events; a native drag now shows the dragged element under the cursor, also when a scene
  drives `page.mouse` itself. `d.dropFiles(target, files)` drags real files in from the side of the shot. The cursor now
  stays in the shot while the camera moves. `d.key('Meta+K')`
  presses a shortcut and shows it as keycaps over the video. `d.type(field, text, { click: false })` types into a field that
  is already focused.
- d8120ce: Looks and cursors. A video is now set in a look: `aura` (the new default), `poster`, `blueprint`, `steps` or `night`,
  each with its own ground, window, caption type and motion, in 16:9, 1:1 (`--style square`, new) and 9:16. Choose with
  `look: { name, accent }` or `--look` and `--accent`; the palette is built from your brand colour. Write your own with
  `looks`. The page is sized to fill the look's window, so a default video is now 1920 × 1080, and the page about
  1400 × 790 in place of 1440 × 900.
  
  Comparisons are set in the look too, side by side or stacked, in all three formats; a scene that sets `stage`, or a project
  that sets `frame`, keeps the plain stage.
  
  The old frames stay as the plain choice: a project that sets `frame` records as before; one that sets neither gets
  `aura`, and `frame: 'studio'` brings its old video back.
  
  The cursor has a `style` (`arrow`, `system`, `dot`, `touch`), a `size` (`small`, `medium`, `large` or a number), a `name`,
  an `avatar` and a `click` effect (`ring`,
  `ripple`, `ink`, `none`). `cursorColor` and `cursorLabel` still work in the config; `Director` and `Director.prepare`
  take one `pointer` in place of the two.
- 44d3540: Film frame by frame. The page's clock now stands still while filming and moves on one frame (1 / fps) per
  screenshot: timers, animation frames, `Date`, `performance.now()`, CSS transitions and Web Animations all follow
  it. Every frame of the video is a new moment (no repeated frames in motion, however slow the screenshot), and the
  same script films the same frames on every run. The cursor moves at sub-pixel positions and the text caret no
  longer blinks. `Director.until()` waits on the page while filming. `clock: 'slowmo'` keeps the old engine.
  
  Fix: the encode no longer rounds frame times to 1/25 s. ffmpeg read each captured still on a 25 fps clock, so
  at most 25 distinct page frames a second reached the 60 fps video, in either engine.
  
  Launch the full Chromium in new headless mode without the GPU. On an M4 Mac mini the headless shell hung on its
  first screenshot, and with the GPU on the same push-in rendered with slightly different edges from run to run.
  Caption cards wait two frames before their screenshot.

### Patch Changes

- 9ee889e: The cursor stays in a zoomed shot in the cases that were left: the arc of a move near the edge no longer swings out of
  the picture, a target within an arrow's width of the right or bottom edge re-aims the camera so the arrow is seen, and
  with `clock: 'slowmo'` a resting cursor goes along with the camera too, and the encode warns when one is lost.
- fd7a33e: The cursor, its click ring, annotations and spec marks stay visible over modal dialogs, popovers and fullscreen elements,
  which used to cover them.
- c146f7f: The SOP and the agent skill explain how to record an app with a login: signing in off film, a saved session for Google
  or magic-link logins, and seed data that is the same in every recording. The `aura` look's light no longer turns brown
  with a red or orange accent.
- afe42aa: `look: { name, page }` and `--page` set the page's width in a look, for every format or for each one. A narrower page makes
  the app's UI larger in the same window, so small text can be read on a phone.
- c146f7f: `evertake pr` prints the full error to the log when it can't make a scene's side-by-side video, not only its first line in
  the comment.
- 7a2b092: Fixes found by letting agents record apps they had never seen:
  
  - A canvas is as sharp in a final as the rest of the page: the pixel ratio no longer drops to 1 when filming starts.
  - `click`, `hover` and `dragTo` don't wheel a target that is already in view on a page that can't scroll, so whiteboards
    and maps no longer pan under the cursor.
  - A scene can go from page to page: the new page's clock is stepped from its first moment, and a screenshot lost while
    the page changes is taken again. `focus()` and `frame()` wait for their targets.
  - `select()` takes a native `<select>` and shows its list.
  - `serve(command)` finds the address by itself, `serveFolder('.')` serves plain files, and `init` uses both.
  - A Chromium already in `PLAYWRIGHT_BROWSERS_PATH` is used when Playwright's own can't be downloaded.
  - A web font that did not load is named after the recording, and an error prints its message without a stack trace
    (`DEMO_DEBUG=1` shows it).
  - `evertake sheet` has a tile every half second and no empty rows.
  - The agent skill says which look, format, camera and cursor suit which video, and what to check in a preview.
- b521134: The same scene films the same frames when the page waits on work outside its clock, such as reading a dropped file.
  `d.until()` now gives that work up to a second before it films; on a busy machine it used to film a frame or more
  meanwhile, which moved the rest of the video, and pull requests reported demos as changed that were not.

## 0.1.0-beta.0

### Minor Changes

- b1ab453: First release. evertake started as `@atom63/demo-recorder` 0.1.0-beta.8: the same recorder, renamed, with a
  neutral cursor (`cursorColor` sets yours, `cursorLabel` adds a name tag), compiled JavaScript instead of a
  TypeScript runtime, and `demo.config.ts` loaded by jiti, so `tsx` is no longer needed.
- 31e4a3b: Frame every recording as a window on a background. `studio` (the default) is a rounded window with a soft
  shadow on a light gradient, `browser` adds an address bar, `bare` is a hairline on a dark ground, and `none`
  keeps the page edge to edge. Set `frame` in the config or a style, or pass `--frame` for one run; options take
  a `theme`, a CSS `background` and the bar's `url`. The output keeps its size; the page is scaled into the window.
- f9a3f1a: `evertake init` now sets a project up in one command: it adds evertake and playwright with the project's package manager, writes a `demo.config.ts` that starts the app (Vite in process, or Next.js, Nuxt, Astro, Angular and any `dev` script through the new `serve()` helper), adds a `demo` script and `demos/` to `.gitignore`, and downloads Chromium. `evertake doctor` checks Node, ffmpeg (with libx264), Playwright, Chromium and the config, with the fix for each. The first recording on a new machine downloads Chromium if it is missing.
- 472f8c1: Pull request mode: `--manifest` records what a run wrote, `evertake pr` lays each changed scene before and after with a GIF and writes the comment, and the `atom63/evertake` GitHub Action runs both on every pull request. `evertake init` adds the workflow.
- a953e23: Add the `vertical` style (9:16, 1080×1920, phone viewport, captions over the picture) and a `--gif` flag that writes a GIF next to each recorded MP4.

### Patch Changes

- 5cf4964: The agent skill now starts with `evertake doctor` and covers the vertical style, GIFs and the pull request workflow. `init` pins exact versions of evertake and Playwright.
- Publish without npm provenance for now: npm only accepts it from a public repository.
- ba6d399: Pull request mode is sturdier: a base run that fails is named in the comment instead of showing every scene as new; a base without a scene the head adds skips it; one scene's video failing no longer loses the whole comment; a read-only token (Dependabot) or a media push that fails warns instead of failing the check; the sticky comment is only ever this action's own; reused runners no longer trip on a leftover worktree; bun projects without bun get a clear error. `serve()` refuses a URL that already answers and stops its server on Ctrl-C. The first-run Chromium download uses the Playwright that launches it. `--publish` copies GIFs only with `--gif`. The vertical style no longer sets `isMobile`.
