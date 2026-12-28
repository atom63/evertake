/**
 * The page's `<video>` elements under the director's control. A video plays on the browser's own media clock, which no
 * init script can stop, so a filmed page's videos ran on in real time while its clock stood still.
 *
 * Each video stays as the page left it, playing or paused, but at a speed of 0: `advance(ms)` seeks every playing one
 * on by `ms` and waits for its picture. The page goes on seeing the speed it set, and not the events of those seeks.
 * With `clock: 'slowmo'` videos play, slowed like the rest of the page.
 *
 * Not held: live streams and other videos that can't seek, an `autoplay` video in a shadow root, and any in an
 * `<iframe>`, whose clock isn't stopped either.
 *
 * Like `installClock`, the function is self-contained, so that its source can be sent to the page. It goes in before
 * the clock scripts: its time limits are in real time.
 */

export interface VideoControl {
  /** From now on videos play at `factor` times the speed the page wants. At 0 only `advance()` moves them. */
  start: (factor: number) => void
  /**
   * Moves the playing videos on by `ms` and waits until they show it. Call before the page's own clock moves on, so
   * that a page that draws its videos on a canvas draws this frame's. Returns the videos found not to seek.
   */
  advance: (ms: number) => Promise<string[]>
  /** Whether a quick copy of one is being made (`seekable.ts`), which no video's time limit counts. */
  copying: (on: boolean) => void
  /** Waits for the seeks the page itself began, as one that scrubs a video while it scrolls does. */
  settled: () => Promise<void>
}

function installVideos() {
  if (window.__demoVideos) return
  /** How long a frame waits for a video, in real milliseconds. One that took longer isn't waited for until it is there. */
  const PATIENCE = 5000
  const realTimeout = window.setTimeout.bind(window)
  const realNow = performance.now.bind(performance)
  const media = HTMLMediaElement.prototype
  const videos = HTMLVideoElement.prototype
  const speed = Object.getOwnPropertyDescriptor(media, 'playbackRate')!
  const { play } = media
  const nextPicture = videos.requestVideoFrameCallback
  type Held = {
    /** The speed the page wants, and the one the video was given for it. */
    rate: number
    speed: number
    /** Where the video is, in seconds, exactly: what it reads back is rounded. */
    time: number
    /** Where the last seek left it. Anything else means that the page moved it. */
    left: number
    /** Events that are still to come of what we did to it, which the page doesn't get. */
    hush: Set<string>
    /** Whether a wait for it ran out. */
    late: boolean
    /** It can't seek, so it plays in real time. */
    free: boolean
  }
  const HUSHED = ['seeking', 'seeked', 'waiting', 'playing', 'ratechange']
  /** Every video there has been, as many are never in the document: a WebGL texture's, say. */
  const known = new Set<HTMLVideoElement>()
  const held = new Map<HTMLVideoElement, Held>()
  let factor: number | undefined

  const setSpeed = (video: HTMLVideoElement, state: Held) => {
    // The slowest Chromium plays at all is 1/16.
    state.speed = factor && state.rate ? Math.min(16, Math.max(1 / 16, state.rate * factor)) : 0
    if (speed.get!.call(video) === state.speed) return
    state.hush.add('ratechange')
    speed.set!.call(video, state.speed)
  }
  const hold = (video: HTMLVideoElement) => {
    known.add(video)
    let state = held.get(video)
    if (factor === undefined || state?.free) return state
    if (!state) {
      state = {
        rate: video.playbackRate, speed: video.playbackRate, time: video.currentTime, left: video.currentTime,
        hush: new Set(), late: false, free: false,
      }
      held.set(video, state)
      // One that is not in the document is out of the window's reach.
      for (const type of HUSHED) video.addEventListener(type, hear, true)
      for (const type of BEGINS) video.addEventListener(type, begin, true)
    }
    // A video that loads something else goes back to its default speed.
    const now = speed.get!.call(video)
    if (now !== state.speed) state.rate = now
    setSpeed(video, state)
    return state
  }
  const hear = (event: Event) => {
    const video = event.target
    const state = video instanceof HTMLVideoElement ? held.get(video) : undefined
    if (state?.hush.delete(event.type)) event.stopImmediatePropagation()
  }
  for (const type of HUSHED) window.addEventListener(type, hear, true)
  // One with `autoplay` starts by itself, and what loads next may seek where the last one couldn't.
  const BEGINS = ['loadstart', 'play']
  const begin = ({ type, target }: Event) => {
    if (!(target instanceof HTMLVideoElement)) return
    if (type === 'play') held.get(target)?.hush.clear()
    else if (held.get(target)?.free) held.delete(target)
    hold(target)
  }
  for (const type of BEGINS) window.addEventListener(type, begin, true)

  const { createElement } = Document.prototype
  Document.prototype.createElement = function (this: Document, ...args: Parameters<typeof createElement>) {
    const element = createElement.apply(this, args)
    if (element instanceof HTMLVideoElement) hold(element)
    return element
  } as typeof createElement
  media.play = function (this: HTMLMediaElement) {
    if (this instanceof HTMLVideoElement) hold(this)
    return play.call(this)
  }
  Object.defineProperty(media, 'playbackRate', {
    ...speed,
    get(this: HTMLVideoElement) {
      const state = held.get(this)
      return state && !state.free ? state.rate : speed.get!.call(this)
    },
    set(this: HTMLVideoElement, rate: number) {
      const state = held.get(this)
      if (!state || state.free) return speed.set!.call(this, rate)
      const before = state.rate
      state.rate = Number(rate)
      setSpeed(this, state)
      if (state.rate !== before) this.dispatchEvent(new Event('ratechange'))
    },
  })
  // The page is told of a picture on its own clock, and a frame waits until it has been.
  const listening = new WeakMap<HTMLVideoElement, object>()
  if (nextPicture)
    videos.requestVideoFrameCallback = function (this: HTMLVideoElement, listener) {
      listening.set(this, {})
      return nextPicture.call(this, (now, picture) => {
        listening.delete(this)
        listener(factor === undefined ? now : performance.now(), picture)
      })
    }

  let copies = 0
  /** Waits until `ready()`, at most `ms`, and returns whether it is. */
  const until = async (ready: () => boolean, ms: number) => {
    for (let start = realNow(); !ready(); await new Promise(done => realTimeout(done, 1)))
      if (copies) start = realNow()
      else if (realNow() - start > ms) return false
    return true
  }
  /** Like `until`, but a video that ran out of time once isn't waited for again until it is ready. */
  const patiently = async (state: Held, ready: () => boolean) => {
    const there = await until(ready, state.late ? 0 : PATIENCE)
    state.late = !there
    return there
  }

  const advance = async (video: HTMLVideoElement, state: Held, ms: number) => {
    const starting = () => video.autoplay && video.paused && video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA
    const loading = () => !video.paused && video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
    const broken = () => Boolean(video.error) || video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE
    const there = () => broken() || !(starting() || loading() || video.seeking)
    if (!(await patiently(state, there)) || broken() || video.paused) return
    const { duration, seekable } = video
    if (video.srcObject || duration === Infinity || !seekable.length || seekable.end(seekable.length - 1) === 0) {
      state.free = true
      speed.set!.call(video, state.rate)
      return video.currentSrc || 'a live stream'
    }
    // Chromium takes a loop back to its start once it has the last picture. That is no move of the page's.
    const looped = video.loop && video.currentTime === 0 && duration - state.time < 0.1
    if (!looped && Math.abs(video.currentTime - state.left) > 1e-3) state.time = video.currentTime
    state.time += (ms / 1000) * state.rate
    if (video.loop) state.time %= duration
    // A hair past it: WebM rounds its times to the millisecond, up as well as down.
    const to = Math.min(state.time + 1e-3, duration)
    const asked = listening.get(video)
    for (const type of ['seeking', 'seeked', 'waiting', 'playing']) state.hush.add(type)
    video.currentTime = to
    state.left = video.currentTime
    await patiently(state, () => !video.seeking)
    if (asked && !(await until(() => listening.get(video) !== asked, 100))) listening.delete(video)
    // At its end it stops by itself, a moment later.
    if (to === duration) await until(() => video.paused, 100)
  }

  const holdAll = () => {
    for (const video of new Set([...known, ...document.querySelectorAll('video')])) hold(video)
  }
  let advancedAt = 0
  window.__demoVideos = {
    start(next) {
      factor = next
      holdAll()
      // What goes round for ever starts at the start of its round, as the page's animations do. It may still be moving
      // on a little, so where it is now says nothing.
      for (const [video, state] of held) if (factor === 0 && video.loop && !video.paused) Object.assign(state, { time: 0, left: NaN })
    },
    async advance(ms) {
      holdAll()
      const moves = [...held].filter(([, state]) => !state.free).map(([video, state]) => advance(video, state, ms))
      const stuck = (await Promise.all(moves)).filter(src => src !== undefined)
      // Filming can be faster than real time, which a video that plays in it would hardly move in.
      if ([...held].some(([video, state]) => state.free && !video.paused))
        await until(() => realNow() >= advancedAt + ms, ms)
      advancedAt = realNow()
      return stuck
    },
    copying(on) {
      copies = Math.max(0, copies + (on ? 1 : -1))
    },
    async settled() {
      const seeks = [...held].filter(([video, state]) => !state.free && video.seeking)
      await Promise.all(seeks.map(([video, state]) => patiently(state, () => !video.seeking)))
    },
  }
}

/** The init script that installs it in every document the page opens. */
export const videoScript = `(${installVideos.toString()})()`
