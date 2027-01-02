import type { AnnotationLayout, NoteSizes } from './annotate.ts'
import type { CarryControl } from './carry.ts'
import type { ClockControl } from './clock.ts'
import type { PageApi } from './sound.ts'
import type { TransitionControl } from './transition.ts'
import type { VideoControl } from './video.ts'

/** What evertake's init scripts put on the filmed page's window. Not part of the package's types. */
declare global {
  interface Window {
    __demoClock: ClockControl
    __demoVideos: VideoControl
    __demoTransitions: TransitionControl
    /** What evertake draws in the page is in here, out of reach of the page's styles (`layer.ts`). */
    __demoLayer: ShadowRoot
    __demoTimeScale: (k: number) => void
    __demoCarry?: CarryControl
    __demoCursorAt?: (x: number, y: number) => void
    /** Mouse presses since the director last looked, on the page's clock. */
    __demoPresses?: number[]
    /** What the page may call itself. */
    evertake?: PageApi
    /** Hands a sound to the director. Only there while one films. */
    __demoSound?: (sound: object) => void
    /** When something large on the page last scrolled, on the page's clock. */
    __demoScrolledAt: number
    __demoNote: {
      measure: (text: string, sizes: NoteSizes) => { width: number; height: number; lines: number }
      show: (text: string, sizes: NoteSizes, layout: AnnotationLayout) => void
      clear: () => void
    }
    __demoSpec?: { add: (id: string, text: string, guides: boolean) => void; clear: () => void }
  }
}
