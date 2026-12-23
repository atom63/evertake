# evertake

## 0.1.0-beta.1

### Minor Changes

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
