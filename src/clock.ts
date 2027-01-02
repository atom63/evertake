/**
 * The page's clock under the director's control, for frame-by-frame filming.
 *
 * `installClock(window)` runs in the page (as an init script, through `clockScript`) and puts the page's timers,
 * animation frames, `Date` and `performance.now()` on one clock. It runs in real time until
 * `window.__demoClock.pause()`; from then on time moves only when the director calls `advance(ms)`, which fires the
 * timers that fall due in order, moves every running CSS transition and Web Animation on by the same amount (the
 * document timeline itself is frozen through CDP), then runs the animation frame callbacks. A screenshot after
 * each `advance(1000 / fps)` is the frame for that moment, however long the page took to draw it. The page reads the
 * frozen timeline's time, and its animations' `startTime`, on this clock too: Motion starts an animation at
 * `performance.now()`, which the frozen timeline would never reach.
 *
 * The function is self-contained (no imports, no closures over this module), so its source can be sent to the
 * page as is, and the self-check can run it against a fake window.
 */

export interface ClockControl {
  /** Stops real time, at `at` (default: where it is): from now on only `advance()` moves the clock. */
  pause: (at?: number) => void
  /** Back to real time, from the clock's current reading. Pending timers keep their due times. */
  resume: () => void
  /**
   * Moves a paused clock on by `ms`, and those of its frames, firing what falls due; returns the visual viewport's page offset, and
   * whether the page may look different: something fell due, an animation ran, or it changed since the last call. */
  advance: (ms: number) => { x: number; y: number; busy: boolean }
  /** This window and the ones in its frames that it can reach: those of its own origin, at any depth. */
  windows: () => ClockWindow[]
  /** Counts what changes in a shadow root too, and moves its animations on. */
  watch: (root: ClockRoot) => void
  /** The clock's reading, in `performance.now()` milliseconds. */
  now: () => number
}

/** A document or a shadow root, as far as the clock goes. */
export interface ClockRoot {
  getAnimations?: () => { playState: string; currentTime: unknown; playbackRate: number }[]
}

/** The parts of a window the clock replaces or reads. */
export interface ClockWindow {
  performance: { now: () => number }
  Date: DateConstructor
  setTimeout: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => unknown
  clearTimeout: (id?: unknown) => void
  setInterval: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => unknown
  clearInterval: (id?: unknown) => void
  requestAnimationFrame: (fn: (time: number) => void) => unknown
  cancelAnimationFrame: (id: unknown) => void
  document?: ClockRoot & {
    timeline?: object
    querySelector?: (selector: string) => unknown
    addEventListener?: (type: string, listener: () => void, capture: boolean) => void
  }
  MutationObserver?: new (listener: () => void) => {
    observe: (node: unknown, options: Record<string, boolean>) => void
    takeRecords: () => unknown[]
  }
  visualViewport?: { pageLeft: number; pageTop: number } | null
  Animation?: { prototype: object }
  AnimationTimeline?: { prototype: object }
  /** The windows in its frames, by index. */
  length?: number
  [frame: number]: unknown
  __demoClock?: ClockControl
}

export function installClock(win: ClockWindow) {
  if (win.__demoClock) return
  const realNow = win.performance.now.bind(win.performance)
  const realTimeout = win.setTimeout.bind(win)
  const realClear = win.clearTimeout.bind(win)
  const realFrame = win.requestAnimationFrame.bind(win)
  const RealDate = win.Date
  const dateAt0 = RealDate.now()
  const perfAt0 = realNow()
  // Real time until paused: `offset` keeps the reading continuous across pause and resume.
  let paused = false
  let virtual = 0
  let offset = 0
  const now = () => (paused ? virtual : realNow() + offset)
  type Timer = {
    id: number
    due: number
    fn: (...args: unknown[]) => void
    args: unknown[]
    every?: number
    real?: unknown
  }
  let nextId = 1
  let order = 0
  const timers = new Map<number, Timer & { seq: number }>()
  const frames = new Map<number, { fn: (time: number) => void }>()
  let frameRequested = false

  // What changes the page from outside its clock: input, and whatever the network brings.
  let stirred = true
  const stir = () => void (stirred = true)
  const changes = win.MutationObserver && new win.MutationObserver(stir)
  const roots: ClockRoot[] = []
  const watch = (root: ClockRoot) => {
    roots.push(root)
    changes?.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
  }
  if (win.document) watch(win.document)
  for (const type of [
    'pointerdown', 'pointerup', 'keydown', 'keyup', 'input', 'change', 'focusin', 'focusout', 'selectionchange',
    'scroll', 'toggle', 'load',
  ])
    win.document?.addEventListener?.(type, stir, true)

  const fire = (timer: Timer & { seq: number }) => {
    stirred = true
    if (timer.every !== undefined) {
      timer.due += Math.max(timer.every, 1)
      timer.seq = order += 1
      arm(timer)
    } else timers.delete(timer.id)
    try {
      timer.fn(...timer.args)
    } catch (error) {
      realTimeout(() => {
        throw error
      }, 0)
    }
  }
  // In real time each timer also has a real one; it fires only if the clock is still running in real time.
  const arm = (timer: Timer & { seq: number }) => {
    if (paused) return
    if (timer.real !== undefined) realClear(timer.real)
    timer.real = realTimeout(
      () => {
        timer.real = undefined
        if (!paused && timers.get(timer.id) === timer) fire(timer)
      },
      Math.max(0, timer.due - now())
    )
  }
  const schedule = (fn: unknown, ms: unknown, args: unknown[], repeat: boolean) => {
    const delay = Math.max(0, Number(ms) || 0)
    const timer = {
      id: nextId++,
      due: now() + delay,
      fn: typeof fn === 'function' ? (fn as Timer['fn']) : () => undefined,
      args,
      every: repeat ? delay : undefined,
      seq: (order += 1),
    }
    timers.set(timer.id, timer)
    arm(timer)
    return timer.id
  }
  const cancel = (id: unknown) => {
    const timer = timers.get(Number(id))
    if (!timer) return
    if (timer.real !== undefined) realClear(timer.real)
    timers.delete(timer.id)
  }
  const runFrames = () => {
    if (frames.size) stirred = true
    const batch = [...frames.values()]
    frames.clear()
    const time = now()
    for (const frame of batch)
      try {
        frame.fn(time)
      } catch (error) {
        realTimeout(() => {
          throw error
        }, 0)
      }
  }
  const requestRealFrame = () => {
    if (paused || frameRequested || frames.size === 0) return
    frameRequested = true
    realFrame(() => {
      frameRequested = false
      if (!paused) runFrames()
      requestRealFrame()
    })
  }

  win.performance.now = now
  function FakeDate(this: unknown, ...args: unknown[]) {
    const at = Math.round(dateAt0 + now() - perfAt0)
    if (!new.target) return new RealDate(at).toString()
    return args.length
      ? new (RealDate as unknown as new (...a: unknown[]) => Date)(...args)
      : new RealDate(at)
  }
  FakeDate.prototype = RealDate.prototype
  FakeDate.now = () => Math.round(dateAt0 + now() - perfAt0)
  FakeDate.parse = RealDate.parse
  FakeDate.UTC = RealDate.UTC
  win.Date = FakeDate as unknown as DateConstructor
  win.setTimeout = (fn, ms, ...args) => schedule(fn, ms, args, false)
  win.setInterval = (fn, ms, ...args) => schedule(fn, ms, args, true)
  win.clearTimeout = cancel
  win.clearInterval = cancel
  win.requestAnimationFrame = fn => {
    const id = nextId++
    frames.set(id, { fn })
    requestRealFrame()
    return id
  }
  win.cancelAnimationFrame = id => void frames.delete(Number(id))

  // The document timeline stands still while paused, so a time on it is as far behind the clock as `behind()` says.
  // Both ways of reading it and the one way of writing it are moved by that much, or times copied from one to another
  // would no longer agree. No other timeline is frozen, and a scroll timeline's times are percentages.
  const frozen = win.document?.timeline
  const timelineTime = win.AnimationTimeline && Object.getOwnPropertyDescriptor(win.AnimationTimeline.prototype, 'currentTime')
  const startTime = win.Animation && Object.getOwnPropertyDescriptor(win.Animation.prototype, 'startTime')
  if (frozen && timelineTime?.get && startTime?.get && startTime.set) {
    const readTimeline = timelineTime.get
    const { get: readStart, set: writeStart } = startTime
    const behind = (timeline: unknown) => (paused && timeline === frozen ? virtual - Number(readTimeline.call(frozen)) : 0)
    const moved = (time: unknown, by: number) => (typeof time === 'number' ? time + by : time)
    Object.defineProperty(win.AnimationTimeline!.prototype, 'currentTime', {
      ...timelineTime,
      get(this: object) {
        return moved(readTimeline.call(this), behind(this))
      },
    })
    Object.defineProperty(win.Animation!.prototype, 'startTime', {
      ...startTime,
      get(this: { timeline: unknown }) {
        return moved(readStart.call(this), behind(this.timeline))
      },
      set(this: { timeline: unknown }, time: unknown) {
        writeStart.call(this, moved(time, -behind(this.timeline)))
      },
    })
  }

  // A frame of another origin throws at the first touch.
  const inner = () => {
    const found: ClockWindow[] = []
    for (let i = 0; i < (win.length ?? 0); i += 1)
      try {
        const frame = win[i] as ClockWindow
        if (frame.__demoClock) found.push(frame)
      } catch {}
    return found
  }

  win.__demoClock = {
    now,
    windows: () => [win, ...inner().flatMap(frame => frame.__demoClock!.windows())],
    watch,
    pause(at = now()) {
      if (paused) return
      virtual = at
      paused = true
      for (const timer of timers.values())
        if (timer.real !== undefined) {
          realClear(timer.real)
          timer.real = undefined
        }
    },
    resume() {
      if (!paused) return
      offset = virtual - realNow()
      paused = false
      for (const timer of timers.values()) arm(timer)
      requestRealFrame()
    },
    advance(ms: number) {
      const target = virtual + Math.max(0, ms)
      // Timers in due order (ties in the order they were set), each at its own moment.
      for (let guard = 0; guard < 100_000; guard += 1) {
        let first: (Timer & { seq: number }) | undefined
        for (const timer of timers.values())
          if (
            timer.due <= target &&
            (!first || timer.due < first.due || (timer.due === first.due && timer.seq < first.seq))
          )
            first = timer
        if (!first) break
        virtual = Math.max(virtual, first.due)
        fire(first)
      }
      const step = Math.max(0, ms)
      virtual = target
      // CSS transitions, CSS animations and Web Animations: the timeline is frozen, so move each one on itself.
      for (const animation of new Set(roots.flatMap(root => root.getAnimations?.() ?? [])))
        if (animation.playState === 'running') {
          stirred = true
          if (typeof animation.currentTime === 'number')
            animation.currentTime = animation.currentTime + step * animation.playbackRate
        }
      runFrames()
      // Each frame has a clock of its own, which stops when it is first seen here.
      for (const frame of inner()) {
        frame.__demoClock!.pause()
        frame.__demoClock!.advance(ms)
      }
      // These draw without a word to the page around them.
      const busy = stirred || Boolean(changes?.takeRecords().length || win.document?.querySelector?.('iframe, video, canvas'))
      stirred = false
      return { busy, x: win.visualViewport?.pageLeft ?? 0, y: win.visualViewport?.pageTop ?? 0 }
    },
  }
}

/** The init script that installs the clock in every document the page opens. */
export const clockScript = `(${installClock.toString()})(window)`

/**
 * How many frames to film so that the scene clock reads `elapsed + ms`, when `frame` frames are filmed: the
 * scene clock keeps exact milliseconds and the frame count follows it, so many short waits do not drift.
 */
export function framesFor(frame: number, elapsed: number, ms: number, fps: number) {
  return Math.max(0, Math.round(((elapsed + Math.max(0, ms)) * fps) / 1000) - frame)
}
