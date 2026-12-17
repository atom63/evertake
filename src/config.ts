import type { BrowserContextOptions } from 'playwright'
import type { CaptionOptions, CaptionPlace } from './captions.ts'
import type { ComparisonScene } from './compare.ts'
import type { Scene, UiAdapter } from './director.ts'
import type { CameraMotion } from './motion.ts'

/** A running app to record: its URL, and how to stop it when the run is done. */
export interface RunningServer {
  url: string
  close?: () => Promise<void> | void
}

/** One look for the videos: page size, video width and file name. `default` and `spec` are built in. */
export interface StyleConfig {
  /** The page the scene runs in, in CSS pixels. */
  viewport: { width: number; height: number }
  /** Final video width in pixels; the height follows the viewport's aspect ratio. */
  width: number
  /** File name for a scene, without the folder. Default `<id>.mp4` for `default`, `<id>.<style>.mp4` otherwise. */
  file?: (sceneId: string) => string
  /** Where this style's caption cards go, unless the config's `captions.place` says. Default `band`. */
  captions?: CaptionPlace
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
   * The one camera move: curve and length shared by every zoom, pan and cursor move. Pass the project's own motion
   * token (the one its UI animates with) so the videos and the product move alike. Default 0.8 s ease-in-out.
   */
  motion?: CameraMotion
  /** Browser context for every scene. Default: dark colour scheme, `en-US`. */
  context?: BrowserContextOptions
  /** Where the project's controls keep their parts (sliders, selects). See `UiAdapter`. */
  ui?: Partial<UiAdapter>
  /**
   * Caption cards: `place` a band under the video (default; the `spec` style uses `overlay`) or a lower third
   * over it, `theme` the band's colours (default: the context's colour scheme). A comparison's band takes its
   * stage's colours.
   */
  captions?: CaptionOptions
  /** Styles, added to or replacing the built-in `default` and `spec`. */
  styles?: Record<string, StyleConfig>
  /** Output folder. Default `demos` (previews go to `demos/preview`). */
  outDir?: string
  /** Scratch folder for frames. Default `node_modules/.cache/evertake`. */
  workDir?: string
  /** Output frame rate. Default 60. */
  fps?: number
  /** How many times slower than real time the page plays while filming. Default 4; 1 films in real time. */
  slowmo?: number
  /** A name tag beside the cursor, like a multiplayer cursor, or `false` for the bare arrow. Default `false`. */
  cursorLabel?: string | false
  /** The cursor's fill, click ring and name tag colour (any CSS colour). Default a neutral near-black. */
  cursorColor?: string
  /** Longest a page stall outside `hold()` lasts in the video, in seconds. Default 0.12. */
  maxStall?: number
  /** Files that `verifyMotion` scans for per-call camera timing. Default: none (pass your scene files). */
  sceneFiles?: string[]
}

export const BUILT_IN_STYLES: Record<string, StyleConfig> = {
  // 16:10 workbench demo.
  default: { viewport: { width: 1440, height: 900 }, width: 1920 },
  // Square, one tweak per beat, captions and spec marks. A 1200 px square page still fits most desktop layouts.
  spec: { viewport: { width: 1200, height: 1200 }, width: 2160, captions: 'overlay' },
}

/** Type helper for `demo.config.ts`. */
export function defineConfig(config: DemoConfig): DemoConfig {
  return config
}
