/**
 * The page's view transitions (`document.startViewTransition()`, and those between pages) on the stepped clock.
 *
 * Chromium without a frame rate limit, which is how evertake films quickly, stops drawing for good when one runs. So
 * in that browser each is skipped, and the director is told. In one with the limit (`viewTransitions: true`), a
 * transition has two parts. While the page changes, Chromium draws nothing and a screenshot would wait, so the last
 * picture stays. After that its animations are like any other on the page, and the clock moves them.
 *
 * Like `installClock`, the function is self-contained, and it goes in before the clock: its time limit is in real time.
 */

/** What the director has to know of the transitions. */
export interface TransitionState {
  /** Nothing can be drawn now: the page's change waits for something, its clock perhaps. */
  frozen: boolean
  /** A transition runs, so each frame is a new one. */
  running: boolean
  /** One was skipped since the last call, as this browser can't show it. */
  skipped: boolean
}

export interface TransitionControl {
  /** Whether this page, or one in its frames, is changing now. */
  changing: () => boolean
  /** This window's own. */
  state: () => TransitionState
  /** Waits for a page that is changing, this one or one in its frames, and returns the state of them all. */
  settled: () => Promise<TransitionState>
}

type Transition = { ready: Promise<unknown>; finished: Promise<unknown>; skipTransition: () => void }

function installTransitions(shown: boolean) {
  if (window.__demoTransitions) return
  /** How long a change may take before frames go on without it, in real milliseconds. Chromium gives up after 4 s. */
  const PATIENCE = 1000
  const realTimeout = window.setTimeout.bind(window)
  const realNow = performance.now.bind(performance)
  let current: Transition | undefined
  let changing = false
  let left = PATIENCE
  let skipped = false

  // The cursor would be a part of the page's two pictures, and fade from one to the other. With a name it is a picture of
  // its own, above them, and always the new one.
  const name = (on: boolean) => {
    const layer = window.__demoLayer?.host as HTMLElement | undefined
    if (on) layer?.style.setProperty('view-transition-name', 'evertake', 'important')
    else layer?.style.removeProperty('view-transition-name')
  }
  const style = () => {
    if (document.getElementById('demo-transition')) return
    const sheet = document.createElement('style')
    sheet.id = 'demo-transition'
    sheet.textContent = `
      ::view-transition-group(evertake) { animation: none !important; z-index: 2147483647 !important; }
      ::view-transition-old(evertake) { display: none !important; }
      ::view-transition-new(evertake) { animation: none !important; opacity: 1 !important; mix-blend-mode: normal !important; }`
    document.documentElement.appendChild(sheet)
  }
  const follow = (transition: Transition) => {
    if (!shown) {
      skipped = true
      transition.ready.catch(() => undefined)
      transition.skipTransition()
      return transition
    }
    current = transition
    changing = true
    const mine = (then: () => void) => () => {
      if (current === transition) then()
    }
    const ready = mine(() => (changing = false))
    const over = mine(() => {
      current = undefined
      changing = false
      name(false)
    })
    transition.ready.then(ready, ready)
    transition.finished.then(over, over)
    return transition
  }

  const start = Document.prototype.startViewTransition
  if (start)
    Document.prototype.startViewTransition = function (this: Document, ...args: Parameters<typeof start>) {
      if (shown) {
        style()
        name(true)
      }
      return follow(start.apply(this, args)) as ReturnType<typeof start>
    }
  // From one page to the next, with `@view-transition { navigation: auto }`. The next page's cursor isn't drawn yet.
  for (const type of ['pageswap', 'pagereveal'])
    window.addEventListener(type, event => {
      const { viewTransition } = event as Event & { viewTransition?: Transition | null }
      if (viewTransition) follow(viewTransition)
    })

  const windows = () => window.__demoClock.windows() as unknown as Window[]
  const all = () =>
    windows()
      .map(({ __demoTransitions }) => __demoTransitions.state())
      .reduce((one, other) => ({
        frozen: one.frozen || other.frozen,
        running: one.running || other.running,
        skipped: one.skipped || other.skipped,
      }))
  window.__demoTransitions = {
    changing: () => changing || windows().some(frame => frame !== window && frame.__demoTransitions.changing()),
    state() {
      const seen = skipped
      skipped = false
      return { frozen: changing, running: Boolean(current), skipped: seen }
    },
    // The wait is on this window's timers: those of a frame that is taken away never come.
    async settled() {
      let state = all()
      for (const begin = realNow(), patience = left; state.frozen && left > 0; left = patience - (realNow() - begin)) {
        await new Promise(done => realTimeout(done, 1))
        const next = all()
        state = { ...next, skipped: state.skipped || next.skipped }
      }
      if (!state.frozen) left = PATIENCE
      return state
    },
  }
}

/** The init script that installs it in every document the page opens. `shown`: the browser can draw a transition. */
export const transitionScript = (shown: boolean) => `(${installTransitions.toString()})(${shown})`
