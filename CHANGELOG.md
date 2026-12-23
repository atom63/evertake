# evertake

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
