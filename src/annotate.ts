/**
 * Annotations: a short note in a bubble, joined by a straight leader line to a dot on the UI it is about. They
 * are drawn in the recorded page, so the camera zooms them with the pixels they point at and they stay aligned
 * at any zoom. Sizes are counter-scaled by the shot's zoom, so a note reads the same size in every shot.
 */

import { type Box, type Point, pointIn, SANS, type Size } from './draw.ts'

export type AnnotationEdge = 'top' | 'bottom' | 'left' | 'right'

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

export type NoteSizes = { [K in keyof typeof ANNOTATION_SIZES]: number }

/** Page pixels per size unit, for a page this wide filmed at this zoom. */
export function annotationScale(viewportWidth: number, zoom: number) {
  return viewportWidth / (1920 * Math.max(1, zoom))
}

export interface AnnotationLayout {
  bubble: Box
  /** From the dot's centre to the bubble's edge. */
  line: { x1: number; y1: number; x2: number; y2: number }
  dot: Point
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
  anchor: Point
  target: Box
  bubble: Size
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
    const before = side === 'top' || side === 'left'
    // Work as if the bubble goes above or below: swap the axes for left and right (and back).
    const turn = (b: Box): Box => (vertical ? b : { x: b.y, y: b.x, width: b.height, height: b.width })
    const anchor = turn({ ...input.anchor, width: 0, height: 0 })
    const target = turn(input.target)
    const shot = turn(input.shot)
    const size = turn({ ...input.bubble, x: 0, y: 0 })

    // Across the line: centre on the anchor, slide inside the shot.
    const lo = shot.x + input.inset
    const hi = shot.x + shot.width - input.inset - size.width
    if (hi < lo) continue
    const x = Math.min(Math.max(anchor.x - size.width / 2, lo), hi)
    if (anchor.x < x + input.corner || anchor.x > x + size.width - input.corner) continue

    // Along the line: a fixed length, further out when the target would be closer than `gap`.
    const near = before
      ? Math.min(anchor.y - input.line, target.y - input.gap)
      : Math.max(anchor.y + input.line, target.y + target.height + input.gap)
    const y = before ? near - size.height : near
    if (y < shot.y + input.inset || y + size.height > shot.y + shot.height - input.inset) continue

    const { x: x1, y: y1 } = input.anchor
    return {
      bubble: turn({ ...size, x, y }),
      line: { x1, y1, x2: vertical ? x1 : near, y2: vertical ? near : y1 },
      dot: { x: x1, y: y1 },
      side,
    }
  }
  throw new Error(
    `annotation doesn't fit on either side of its target without leaving the shot or covering the target (${input.edge}); pick another edge or a wider shot`
  )
}

/** The anchor on a target box: the middle of an edge, or a point inside the box. */
export function annotationAnchor(box: Box, edge: AnnotationEdge, at?: Point) {
  if (at) return { x: box.x + at.x, y: box.y + at.y }
  const [ax, ay] = { top: [0.5, 0], bottom: [0.5, 1], left: [0, 0.5], right: [1, 0.5] }[edge]
  return pointIn(box, ax, ay)
}

/** The in-page half: measure a bubble, place the note, clear it. */
export const annotationScript = (ease: string) => `
(() => {
  if (window.__demoNote) return
  window.__demoStyle(\`
    .demo-note { position: fixed; inset: 0; z-index: 2147483646; pointer-events: none; --ink: #18181b; --paper: #fafafa; }
    @media (prefers-color-scheme: dark) { .demo-note { --ink: #fafafa; --paper: #18181b; } }
    .demo-note__bubble { unicode-bidi: plaintext; position: absolute; box-sizing: border-box; background: var(--ink); color: var(--paper);
      font-family: ${SANS}; font-weight: 560;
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
  \`)
  /** The note's layer: any marks, and the bubble with its type set and this much more style. */
  const draw = (text, s, style, marks = '') => {
    const layer = window.__demoDraw('demo-note', marks + '<div class="demo-note__bubble"></div>')
    const bubble = layer.lastChild
    bubble.textContent = text
    bubble.style.cssText = \`font-size: \${s.font}px; padding: \${s.padY}px \${s.padX}px; border-radius: \${s.radius}px;
      max-width: \${s.maxWidth}px; \${style}\`
    return layer
  }
  const clear = () => {
    for (const old of window.__demoLayer.querySelectorAll('.demo-note:not([data-out])')) {
      old.dataset.out = ''
      setTimeout(() => old.remove(), 200)
    }
  }
  window.__demoNote = {
    clear,
    measure(text, s) {
      const layer = draw(text, s, 'width: max-content')
      layer.dataset.measure = ''
      const { width, height } = layer.lastChild.getBoundingClientRect()
      layer.remove()
      return { width: Math.ceil(width), height: Math.ceil(height), lines: Math.round((height - 2 * s.padY) / (s.font * 1.3)) }
    },
    show(text, s, { line: { x1, y1, x2, y2 }, dot, bubble, side }) {
      clear()
      // The dot and line are SVG in page coordinates: drawn where they are, not snapped to whole CSS pixels like
      // boxes are, so they stay on the anchor and on each other at any zoom. The line runs on under the bubble, so a
      // bubble snapped half a pixel away never shows a gap.
      const dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1)
      const from = dx > 0 ? 'left' : dx < 0 ? 'right' : dy > 0 ? 'top' : 'bottom'
      const circle = (part, r) => \`<circle class="demo-note__\${part}" cx="\${dot.x}" cy="\${dot.y}" r="\${r}"/>\`
      const rise = { top: '0, 4px', bottom: '0, -4px', left: '4px, 0', right: '-4px, 0' }[side]
      draw(text, s, \`left: \${bubble.x}px; top: \${bubble.y}px; width: \${bubble.width}px; height: \${bubble.height}px;
        --rise: translate(\${rise})\`,
        \`<svg class="demo-note__marks" width="\${innerWidth}" height="\${innerHeight}" viewBox="0 0 \${innerWidth} \${innerHeight}">
          <line class="demo-note__line" x1="\${x1}" y1="\${y1}" x2="\${x2 + dx * s.padY}" y2="\${y2 + dy * s.padY}"
            stroke-width="\${s.stroke}" style="--grow: \${dx ? 'scaleX(0)' : 'scaleY(0)'}; --from: \${from}"/>
          \${circle('ring', s.dot / 2 + s.ring)}\${circle('dot', s.dot / 2)}</svg>\`)
    },
  }
})()
`
