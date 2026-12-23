/** How long the chip takes to slide in from outside the shot, in milliseconds. */
export const FILE_SLIDE_MS = 320

/** The file chip's widest, in CSS pixels. */
const CHIP_WIDTH = 220

/**
 * What the cursor carries, drawn in the page. A native drag (`draggable`, `dragstart`) has its picture drawn by the
 * operating system, which a page screenshot never holds, so the card would stay behind while a bare cursor moves.
 * This draws it: a copy of the dragged element as it was picked up (or of what the page gave `setDragImage`), and a
 * file chip for files dragged in from the desktop. A drag made of pointer events needs none of it: the page moves
 * its own element.
 *
 * It listens for `dragstart` itself, so a scene that drives `page.mouse` by hand gets the picture too.
 */
export const carryScript = `
(() => {
  if (window.__demoCarry) return
  const style = () => {
    if (document.getElementById('demo-carry-style')) return
    const el = document.createElement('style')
    el.id = 'demo-carry-style'
    el.textContent = \`
      .demo-carry { position: fixed; left: 0; top: 0; z-index: 2147483646; pointer-events: none; will-change: transform; }
      .demo-carry[data-kind='element'] { opacity: .88; filter: drop-shadow(0 8px 18px rgb(0 0 0 / .28)); }
      .demo-carry[data-kind='files'] { display: flex; align-items: center; gap: 8px; box-sizing: border-box; max-width: ${CHIP_WIDTH}px;
        padding: 7px 11px 7px 8px; border-radius: 9px; background: #fff; color: #18181b; white-space: nowrap;
        font: 500 13px/18px -apple-system, BlinkMacSystemFont, 'Inter', system-ui, sans-serif;
        box-shadow: 0 0 0 1px rgb(0 0 0 / .1), 0 8px 20px rgb(0 0 0 / .24); }
      .demo-carry svg { flex: none; }
      .demo-carry__name { overflow: hidden; text-overflow: ellipsis; }
      .demo-carry__more { color: #71717a; }
    \`
    document.head.appendChild(el)
  }
  let carried // { el, dx, dy }: the picture, and the cursor's place in it
  let x = 0, y = 0
  const place = () => {
    if (carried) carried.el.style.transform = 'translate(' + (x - carried.dx) + 'px,' + (y - carried.dy) + 'px)'
  }
  const drop = () => { carried?.el.remove(); carried = undefined }
  const show = (kind, content, dx, dy) => {
    drop()
    style()
    const el = document.createElement('div')
    el.className = 'demo-carry'
    el.dataset.kind = kind
    el.append(...content)
    window.__demoLayer().appendChild(el)
    carried = { el, dx, dy }
    place()
  }
  /** A copy that looks the same outside its place in the page: every computed style is written onto it. */
  const copy = (source, box) => {
    const clone = source.cloneNode(true)
    const from = [source, ...source.querySelectorAll('*')]
    const to = [clone, ...clone.querySelectorAll('*')]
    from.forEach((el, i) => {
      if (!to[i].style) return
      const computed = getComputedStyle(el)
      for (const name of computed) to[i].style.setProperty(name, computed.getPropertyValue(name))
      to[i].style.setProperty('animation', 'none')
      to[i].style.setProperty('transition', 'none')
      to[i].style.setProperty('pointer-events', 'none') // or the copy, under the cursor, would take the drag's events
      to[i].removeAttribute('id')
      if (el instanceof HTMLCanvasElement) to[i].getContext('2d')?.drawImage(el, 0, 0)
    })
    for (const [name, value] of Object.entries({ position: 'static', margin: '0', transform: 'none', translate: 'none',
      'box-sizing': 'border-box', width: box.width + 'px', height: box.height + 'px' })) clone.style.setProperty(name, value)
    return clone
  }
  let image // what the page passed to setDragImage in this dragstart
  const setDragImage = DataTransfer.prototype.setDragImage
  DataTransfer.prototype.setDragImage = function (el, dx, dy) {
    image = { el, dx, dy }
    return setDragImage.call(this, el, dx, dy)
  }
  window.addEventListener('dragstart', (e) => {
    image = undefined
    const source = e.composedPath()[0]
    x = e.clientX
    y = e.clientY
    // Once the page's own listeners have run, like the browser: they may cancel the drag or give an image. This timer is
    // set before any of theirs, so a page that hides the source "after the picture is taken" still can.
    setTimeout(() => {
      if (e.defaultPrevented) return
      const el = image ? image.el : source
      if (!(el instanceof Element)) return
      const box = el.isConnected ? el.getBoundingClientRect() : { width: el.naturalWidth ?? 0, height: el.naturalHeight ?? 0 }
      if (box.width < 2 || box.height < 2) return // a blank image: the page draws the drag itself
      show('element', [copy(el, box)], image ? image.dx : e.clientX - box.left, image ? image.dy : e.clientY - box.top)
    }, 0)
  }, true)
  window.addEventListener('dragover', (e) => window.__demoCarry.at(e.clientX, e.clientY), true)
  for (const type of ['drop', 'dragend', 'mouseup']) window.addEventListener(type, drop, true)
  window.__demoCarry = {
    at(nx, ny) { x = nx; y = ny; place() },
    drop,
    /** side is where they come from: the chip hangs on the other side of the cursor, so the edge doesn't cut it. */
    files(names, side) {
      const name = document.createElement('span')
      name.className = 'demo-carry__name'
      name.textContent = names[0]
      const more = document.createElement('span')
      more.className = 'demo-carry__more'
      more.textContent = names.length > 1 ? '+' + (names.length - 1) : ''
      const icon = document.createElement('template')
      icon.innerHTML = '<svg width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="#71717a" stroke-width="1.3" stroke-linejoin="round"><path d="M1.5 3a2 2 0 0 1 2-2H10l4.5 4.5V17a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2Z" fill="#f4f4f5"/><path d="M10 1v4.5h4.5"/></svg>'
      // Clear of the pointer, whatever its size.
      const gap = 16 * Math.max(1, window.__demoCursorSize ?? 1)
      show('files', [icon.content, name, ...(names.length > 1 ? [more] : [])], -gap, -gap)
      if (side === 'right') { carried.dx = carried.el.offsetWidth + 4; place() }
      carried.el.animate([{ translate: (side === 'right' ? 320 : -320) + 'px 0' }, { translate: '0 0' }],
        { duration: ${FILE_SLIDE_MS}, easing: 'cubic-bezier(.2,0,0,1)' })
    },
  }
})()
`

/** The in-page half's calls, for the director. */
export interface CarryControl {
  /** Moves the picture with the cursor. */
  at: (x: number, y: number) => void
  /** Puts the picture down. */
  drop: () => void
  /** Shows a chip for files on their way in from the desktop. */
  files: (names: string[], side: 'left' | 'right') => void
}
