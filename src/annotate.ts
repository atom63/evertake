/**
 * Annotations: a short note in a bubble, joined by a straight leader line to a dot on the UI it is about. They
 * are drawn in the recorded page, so the camera zooms them with the pixels they point at and they stay aligned
 * at any zoom. Sizes are counter-scaled by the shot's zoom, so a note reads the same size in every shot.
 */

export type AnnotationEdge = 'top' | 'bottom' | 'left' | 'right'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Sizes in output pixels of a 1920-wide video; `annotationScale` turns them into page pixels. */
export const ANNOTATION_SIZES = {
  font: 60,
  padX: 44,
  padY: 26,
  radius: 26,
  maxWidth: 1500,
  line: 84,
  stroke: 5,
  dot: 22,
  ring: 6,
  /** Least space between the bubble and the target's box. */
  gap: 20,
  /** Least space between the bubble and the edge of the shot. */
  inset: 32,
} as const

/** Page pixels per size unit, for a page this wide filmed at this zoom. */
export function annotationScale(viewportWidth: number, zoom: number) {
  return viewportWidth / (1920 * Math.max(1, zoom))
}

export interface AnnotationLayout {
  bubble: Box
  /** From the dot's centre to the bubble's edge. */
  line: { x1: number; y1: number; x2: number; y2: number }
  dot: { x: number; y: number }
  /** The side of the anchor the bubble ended up on. */
  side: AnnotationEdge
}

const OPPOSITE: Record<AnnotationEdge, AnnotationEdge> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
}

/**
 * Where the bubble, line and dot go. The dot's centre is the anchor, exactly. The line runs straight out from
 * it (vertical for top and bottom, horizontal for left and right) and stops at the bubble's edge. The bubble is
 * centred on the line, slid inside the shot when it would cross an edge, and kept `gap` clear of the target;
 * when it doesn't fit on `edge` it flips to the other side. The line never meets the bubble inside a rounded
 * corner. Throws when no placement satisfies all of that, instead of covering the UI.
 */
export function annotationLayout(input: {
  anchor: { x: number; y: number }
  target: Box
  bubble: { width: number; height: number }
  shot: Box
  edge: AnnotationEdge
  /** Page pixels: line length, gap, inset and the corner the line keeps away from. */
  line: number
  gap: number
  inset: number
  corner: number
}): AnnotationLayout {
  for (const side of [input.edge, OPPOSITE[input.edge]]) {
    const vertical = side === 'top' || side === 'bottom'
    // Work as if the bubble goes above or below: swap the axes for left and right.
    const t = <T extends { x: number; y: number }>(p: T) =>
      vertical ? p : { ...p, x: p.y, y: p.x }
    const tb = (b: Box): Box =>
      vertical ? b : { x: b.y, y: b.x, width: b.height, height: b.width }
    const anchor = t(input.anchor)
    const target = tb(input.target)
    const shot = tb(input.shot)
    const size = vertical
      ? input.bubble
      : { width: input.bubble.height, height: input.bubble.width }
    const before = side === 'top' || side === 'left'

    // Across the line: centre on the anchor, slide inside the shot.
    const lo = shot.x + input.inset
    const hi = shot.x + shot.width - input.inset - size.width
    if (hi < lo) continue
    const x = Math.min(Math.max(anchor.x - size.width / 2, lo), hi)
    if (anchor.x < x + input.corner || anchor.x > x + size.width - input.corner) continue

    // Along the line: a fixed length, further out when the target would be closer than `gap`.
    let near: number
    if (before) near = Math.min(anchor.y - input.line, target.y - input.gap)
    else near = Math.max(anchor.y + input.line, target.y + target.height + input.gap)
    const y = before ? near - size.height : near
    if (y < shot.y + input.inset || y + size.height > shot.y + shot.height - input.inset) continue

    const back = (b: Box): Box =>
      vertical ? b : { x: b.y, y: b.x, width: b.height, height: b.width }
    const line = vertical
      ? { x1: input.anchor.x, y1: input.anchor.y, x2: input.anchor.x, y2: near }
      : { x1: input.anchor.x, y1: input.anchor.y, x2: near, y2: input.anchor.y }
    return {
      bubble: back({ x, y, width: size.width, height: size.height }),
      line,
      dot: { ...input.anchor },
      side,
    }
  }
  throw new Error(
    `annotation doesn't fit on either side of its target without leaving the shot or covering the target (${input.edge}); pick another edge or a wider shot`
  )
}

/** The anchor on a target box: the middle of an edge, or a point inside the box. */
export function annotationAnchor(box: Box, edge: AnnotationEdge, at?: { x: number; y: number }) {
  if (at) return { x: box.x + at.x, y: box.y + at.y }
  if (edge === 'top') return { x: box.x + box.width / 2, y: box.y }
  if (edge === 'bottom') return { x: box.x + box.width / 2, y: box.y + box.height }
  if (edge === 'left') return { x: box.x, y: box.y + box.height / 2 }
  return { x: box.x + box.width, y: box.y + box.height / 2 }
}

/** The in-page half: measure a bubble, place the note, clear it. */
export const annotationScript = (ease: string) => `
(() => {
  if (window.__demoNote) return
  window.__demoNote = true
  const style = document.createElement('style')
  style.textContent = \`
    .demo-note { position: fixed; inset: 0; z-index: 2147483646; pointer-events: none; --ink: #18181b; --paper: #fafafa; }
    @media (prefers-color-scheme: dark) { .demo-note { --ink: #fafafa; --paper: #18181b; } }
    .demo-note__bubble { position: absolute; box-sizing: border-box; background: var(--ink); color: var(--paper);
      font-family: Inter, Geist, system-ui, 'PingFang SC', 'Noto Sans CJK SC', sans-serif; font-weight: 560;
      letter-spacing: -0.01em; line-height: 1.3; box-shadow: 0 6px 20px rgb(0 0 0 / .16);
      animation: demo-note-bubble .18s ${ease} .2s both; }
    .demo-note__marks { position: absolute; inset: 0; overflow: visible; }
    .demo-note__line { stroke: var(--ink); transform-box: fill-box; transform-origin: var(--from);
      animation: demo-note-line .16s ${ease} .06s both; }
    .demo-note__ring { fill: var(--paper); }
    .demo-note__ring, .demo-note__dot { transform-box: fill-box; transform-origin: center; animation: demo-note-dot .12s ${ease} both; }
    .demo-note__dot { fill: var(--ink); }
    .demo-note[data-out] { animation: demo-note-out .14s ease-in both; }
    .demo-note[data-measure] { visibility: hidden; }
    @keyframes demo-note-dot { from { transform: scale(0); } }
    @keyframes demo-note-line { from { transform: var(--grow); } }
    @keyframes demo-note-bubble { from { opacity: 0; transform: var(--rise); } }
    @keyframes demo-note-out { to { opacity: 0; } }
  \`
  document.documentElement.append(style)
  const px = n => n + 'px'
  const bubbleStyle = (el, s) => {
    el.style.fontSize = px(s.font)
    el.style.padding = px(s.padY) + ' ' + px(s.padX)
    el.style.borderRadius = px(s.radius)
    el.style.maxWidth = px(s.maxWidth)
  }
  window.__demoNoteMeasure = (text, s) => {
    const layer = document.createElement('div')
    layer.className = 'demo-note'
    layer.dataset.measure = ''
    const bubble = document.createElement('div')
    bubble.className = 'demo-note__bubble'
    bubble.textContent = text
    bubbleStyle(bubble, s)
    bubble.style.width = 'max-content'
    layer.append(bubble)
    document.documentElement.append(layer)
    const r = bubble.getBoundingClientRect()
    layer.remove()
    return { width: Math.ceil(r.width), height: Math.ceil(r.height), lines: Math.round((r.height - 2 * s.padY) / (s.font * 1.3)) }
  }
  window.__demoNoteClear = () => {
    for (const old of document.querySelectorAll('.demo-note:not([data-out])')) {
      old.dataset.out = ''
      setTimeout(() => old.remove(), 200)
    }
  }
  window.__demoNoteShow = (text, s, l) => {
    window.__demoNoteClear()
    const layer = document.createElement('div')
    layer.className = 'demo-note'
    // The dot and line are SVG in page coordinates: drawn where they are, not snapped to whole CSS pixels like
    // boxes are, so they stay on the anchor and on each other at any zoom. The line runs on under the bubble, so a
    // bubble snapped half a pixel away never shows a gap.
    const NS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('class', 'demo-note__marks')
    svg.setAttribute('width', String(innerWidth))
    svg.setAttribute('height', String(innerHeight))
    svg.setAttribute('viewBox', '0 0 ' + innerWidth + ' ' + innerHeight)
    const into = s.padY
    const dx = Math.sign(l.line.x2 - l.line.x1), dy = Math.sign(l.line.y2 - l.line.y1)
    const line = document.createElementNS(NS, 'line')
    line.setAttribute('class', 'demo-note__line')
    line.setAttribute('x1', l.line.x1); line.setAttribute('y1', l.line.y1)
    line.setAttribute('x2', l.line.x2 + dx * into); line.setAttribute('y2', l.line.y2 + dy * into)
    line.setAttribute('stroke-width', s.stroke)
    line.style.setProperty('--grow', dx ? 'scaleX(0)' : 'scaleY(0)')
    line.style.setProperty('--from', dx > 0 ? 'left' : dx < 0 ? 'right' : dy > 0 ? 'top' : 'bottom')
    const ring = document.createElementNS(NS, 'circle')
    ring.setAttribute('class', 'demo-note__ring')
    const dot = document.createElementNS(NS, 'circle')
    dot.setAttribute('class', 'demo-note__dot')
    for (const [c, r] of [[ring, s.dot / 2 + s.ring], [dot, s.dot / 2]]) {
      c.setAttribute('cx', l.dot.x); c.setAttribute('cy', l.dot.y); c.setAttribute('r', r)
    }
    svg.append(line, ring, dot)
    const bubble = document.createElement('div')
    bubble.className = 'demo-note__bubble'
    bubble.textContent = text
    bubbleStyle(bubble, s)
    Object.assign(bubble.style, { left: px(l.bubble.x), top: px(l.bubble.y), width: px(l.bubble.width), height: px(l.bubble.height) })
    const rise = { top: 'translateY(4px)', bottom: 'translateY(-4px)', left: 'translateX(4px)', right: 'translateX(-4px)' }[l.side]
    bubble.style.setProperty('--rise', rise)
    layer.append(svg, bubble)
    document.documentElement.append(layer)
  }
})()
`
