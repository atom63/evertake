import type { BrowserContextOptions } from 'playwright'
import type { CaptionOptions, CaptionPlace } from './captions.ts'
import type { ComparisonScene } from './compare.ts'
import type { CursorOptions, CursorStyle } from './cursor.ts'
import type { Format, Look, LookOptions } from './look.ts'
import type { Scene, UiAdapter } from './director.ts'
import type { FrameOptions, FrameStyle } from './frame.ts'
import type { CameraMotion } from './motion.ts'
import type { Movement } from './movement.ts'
import type { ClickSound, Sounds } from './sound.ts'

/** A running app to record: its URL, and how to stop it when the run is done. */
export interface RunningServer {
  url: string
  close?: () => Promise<void> | void
}

/** One look for the videos: page size, video width and file name. `default` and `spec` are built in. */
export interface StyleConfig {
  /** The page the scene runs in, in CSS pixels. */
  viewport: { width: number; height: number }
  /**
   * The shape a look gives this style's videos: 16:9, 1:1 or 9:16. The look then sizes the page to fill its window,
   * in place of `viewport`. A style without it keeps its `viewport` and takes the nearest shape.
   */
  format?: Format
  /** Final video width in pixels; the height follows the look's format, or the viewport's aspect ratio. */
  width: number
  /** File name for a scene, without the folder. Default `<id>.mp4` for `default`, `<id>.<style>.mp4` otherwise. */
  file?: (sceneId: string) => string
  /** Where this style's caption cards go, unless the config's `captions.place` says. Default `band`. */
  captions?: CaptionPlace
  /**
   * `true`: a scene with no script for this style records its default `run` in this style's page. For styles that
   * only change the page and the frame (`vertical`), not the beats. Default false.
   */
  reusesRun?: boolean
  /** Browser context for this style (a phone's `isMobile`, `hasTouch`, user agent), over the config's. */
  context?: BrowserContextOptions
  /** This style's cursor, over the config's: `touch` for a phone cut, say. */
  cursor?: CursorStyle | CursorOptions
  /** This style's look, over the config's `look` and `frame`. */
  look?: string | LookOptions
  /** This style's frame, over the config's `look` and `frame`. */
  frame?: FrameStyle | FrameOptions | false
}

export interface DemoConfig {
  /** The scenes, one per feature or tool, and before/after comparisons (`ComparisonScene`). One video each. */
  scenes: (Scene | ComparisonScene)[]
  /**
   * The app to record: a URL that is already running, or a function that starts it (a Vite dev server, a static
   * server) and returns its URL. Started once per run.
   */
  server: string | (() => Promise<RunningServer>)
  /**
   * How the camera moves: `steady` (default), `glide`, `snap`, `follow`, `still`, or one of your `movements`. It sets
   * the curve and length of every move, how close each shot gets, how long the camera stays and the room it leaves.
   * A scene's own `movement` goes over it. Comparisons take its curve and length only: their camera stays still.
   */
  movement?: string
  /** Your own movement styles by name, beside the built-in ones. See `Movement`. */
  movements?: Record<string, Movement>
  /**
   * Curve and length for every zoom, pan and cursor move, over the movement style's. Pass the project's own motion
   * token (the one its UI animates with) so the videos and the product move alike. Default: the style's.
   */
  motion?: CameraMotion
  /** Browser context for every scene. Default: dark colour scheme, `en-US`. */
  context?: BrowserContextOptions
  /** Where the project's controls keep their parts (sliders, selects). See `UiAdapter`. */
  ui?: Partial<UiAdapter>
  /**
   * Caption cards: `place` a band under the video (default; the `spec` style uses `overlay`) or a lower third
   * over it, `theme` the band's colours (default: the context's colour scheme). A comparison's band takes its
   * stage's colours. A look sets its own captions.
   */
  captions?: CaptionOptions
  /**
   * The look of the finished videos: `daylight` (default), `dusk`, `paper`, `paper-dark`, `graphite`, `backlight`,
   * `poster`, `keynote`, `split`, `laptop`, `blueprint`, `steps`, `chat`, `chapters`, `block`, `edge`, or one of your `looks`. Pass `{ name, accent }` to build it from your brand colour. It sets the ground, the window, the page
   * size, the captions and the keycaps. A comparison takes it too, unless the scene sets a `stage`.
   */
  look?: string | LookOptions
  /** Your own looks by name, beside the built-in ones. See `Look`. */
  looks?: Record<string, Look>
  /**
   * A plain frame in place of a look, around a page of the style's own size: `studio` a rounded window with a soft shadow on a gradient,
   * `browser` a window with an address bar, `bare` a hairline on a dark ground, `none` (or `false`) the page edge
   * to edge. Pass options for the theme, the background or the bar's address. Comparisons get their plain stage.
   * `captions` applies here: a look sets its own.
   */
  frame?: FrameStyle | FrameOptions | false
  /** Styles, added to or replacing the built-in `default` and `spec`. */
  styles?: Record<string, StyleConfig>
  /** Output folder. Default `demos` (previews go to `demos/preview`). */
  outDir?: string
  /** Scratch folder for frames. Default `node_modules/.cache/evertake`. */
  workDir?: string
  /** Output frame rate. Default 60. */
  fps?: number
  /**
   * How time passes while filming. `frames` (default): the page's clock stands still and moves 1 / fps per frame,
   * so every frame of the video is its own moment and each run films the same frames. `slowmo`: the page plays
   * `slowmo` times slower than real time and frames are captured back to back (the engine before 0.x).
   */
  clock?: 'frames' | 'slowmo'
  /** With `clock: 'slowmo'`: how many times slower than real time the page plays. Default 4; 1 is real time. */
  slowmo?: number
  /**
   * Draw the page with the GPU: for a heavy WebGL page, which takes seconds a frame without it. Default off, as frames
   * can then differ a little from run to run, which `evertake pr` may report as a change.
   */
  gpu?: boolean
  /**
   * Film the page's view transitions (`document.startViewTransition()`). Default off: Chromium can't draw them the way
   * evertake films fastest, so a scene that starts one fails. With it on, recording takes longer.
   */
  viewTransitions?: boolean
  /**
   * The `devicePixelRatio` the page sees. Default 2; previews and drafts use 1. With 1 a heavy WebGL page draws a quarter
   * of the pixels, for a softer canvas. Text and shapes stay as sharp.
   */
  pixelRatio?: 1 | 2
  /**
   * The cursor: `arrow` (default), `system`, `dot` or `touch`, or options for its `size`, its colour, a name and
   * avatar beside it, and what a press shows (`click`: `ring`, `ripple`, `ink` or `none`).
   */
  cursor?: CursorStyle | CursorOptions
  /** Short for `cursor: { name }`. */
  cursorLabel?: string | false
  /** Short for `cursor: { color }`. */
  cursorColor?: string
  /**
   * A click sound on every mouse press, its first peak on the frame that shows the press. `true` is the built-in
   * click, a string your own sound file, `{ file, volume }` both. Default off: the videos have no audio track.
   */
  clickSound?: ClickSound
  /**
   * Your own sounds by name, for `window.evertake?.sound(name)` in the page and `d.sound(name)` in a scene: a file, or
   * `{ file, volume }`. Built in: `felt` and `wood`, each also with `-big`, `-step` and `-end`, and `whoosh`,
   * `thunk`, `metal`, `rattle`, `boot`; `{ volume }` alone changes one's level.
   */
  sounds?: Sounds
  /** Longest a page stall outside `hold()` lasts in the video, in seconds. Default 0.12. */
  maxStall?: number
  /** Files that `verifyMotion` scans for zooms and camera timing by hand. Default: none (pass your scene files). */
  sceneFiles?: string[]
}

export const BUILT_IN_STYLES: Record<string, StyleConfig> = {
  // The workbench demo: 16:9 in a look, 16:10 without one.
  default: { viewport: { width: 1440, height: 900 }, width: 1920, format: 'wide' },
  // 1:1 for feeds, running each scene's own run.
  square: { viewport: { width: 1080, height: 1080 }, width: 1440, format: 'square', reusesRun: true },
  // Square, one tweak per beat, captions and spec marks. A 1200 px square page still fits most desktop layouts.
  spec: { viewport: { width: 1200, height: 1200 }, width: 2160, captions: 'overlay' },
  // 9:16 for Shorts, Reels and TikTok: a phone-width page running each scene's own run, captions over the video.
  vertical: {
    viewport: { width: 405, height: 720 },
    format: 'tall',
    width: 1080,
    captions: 'overlay',
    reusesRun: true,
    // No isMobile: with it Chromium honours <meta viewport>, and a page without one lays out at 980 px and is
    // scaled down, which the cursor and camera maths (in viewport px) do not expect.
  },
}

/** Type helper for `demo.config.ts`. */
export function defineConfig(config: DemoConfig): DemoConfig {
  return config
}
