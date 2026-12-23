// Small drawing helpers: escaped templates, icons, portraits, status marks, times and money.

const escape = value =>
  String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

class Html {
  constructor(text) {
    this.text = text
  }
  toString() {
    return this.text
  }
}

/** A template tag whose values are escaped, unless they came from `html` themselves. */
export function html(strings, ...values) {
  const show = value =>
    value instanceof Html ? value.text : Array.isArray(value) ? value.map(show).join('') : value === false || value == null ? '' : escape(value)
  return new Html(strings.reduce((out, part, i) => out + show(values[i - 1]) + part))
}

const PATHS = {
  inbox: 'M3 11.5h3.6l1.2 2h4.4l1.2-2H17M4.6 4.5h10.8L17 11.5V15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3.5z',
  roadmap: 'M4 4.5h3v11H4zM8.5 4.5h3v7h-3zM13 4.5h3v9h-3z',
  search: 'M9 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM13 13l3.8 3.8',
  plus: 'M10 4.5v11M4.5 10h11',
  up: 'M10 15.5v-11M5.5 9 10 4.5 14.5 9',
  close: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
  check: 'M4.5 10.5l3.5 3.5 7.5-8',
  chevron: 'M6.5 8.5 10 12l3.5-3.5',
  out: 'M8 4H4.5v12H8M12.5 6.5 16 10l-3.5 3.5M16 10H8',
}
export const icon = name =>
  html`<svg class="icon" viewBox="0 0 20 20" aria-hidden="true"><path d="${PATHS[name]}" /></svg>`

/** New: a dashed ring. Planned: a ring. Building: a ring half filled. Shipped: a disc with a tick. */
export const mark = status => html`<svg class="mark" data-status="${status}" viewBox="0 0 16 16" aria-hidden="true">
  <circle class="ring" cx="8" cy="8" r="6.1" />
  ${status === 'building' && html`<path class="pie" d="M8 4.2a3.8 3.8 0 0 1 0 7.6z" />`}
  ${status === 'shipped' && html`<path class="tick" pathLength="1" d="M5.2 8.3 7.2 10.3 10.9 6.1" />`}
</svg>`

// Portraits: background, skin, hair, top, and which hair.
const FACES = {
  ines: ['#ffd9c7', '#f0b995', '#3a2520', '#d9400f', 'bun'],
  mara: ['#cfe6ff', '#f6d0b4', '#e2b55c', '#2f62c9', 'long'],
  theo: ['#ffe39a', '#7d4d33', '#1e1614', '#1f7a5a', 'crop'],
  june: ['#f9cfe0', '#f3cfae', '#191a22', '#5b4bc4', 'fringe'],
  sol: ['#c9ecd6', '#c98d63', '#54301f', '#e0932a', 'curls'],
  anika: ['#ddd6ff', '#a9704a', '#1d1517', '#c23a6b', 'bun'],
  bruno: ['#d5e9ea', '#f2c6a4', '#8a4b26', '#31404f', 'beard'],
  wren: ['#ffd3b8', '#8b5638', '#221815', '#2d8f8f', 'curls'],
  otis: ['#dbe8b8', '#6f4530', '#d8d5d0', '#3d55a8', 'crop'],
  lucia: ['#ffcfcb', '#ecb891', '#6e2f22', '#2a7551', 'long'],
  kit: ['#cde3f5', '#f1cba6', '#20222b', '#e3b32c', 'crop'],
}
const HAIR = {
  crop: ['', 'M10.6 15.5c-.7-6 2.2-8.7 5.6-8.700s6 2.6 5.2 8.700c-.6-2.5-1.6-3.7-2.6-4.3-2 .7-4.3.7-6 .1-1 .8-1.8 2-2.2 4.200z'],
  bun: ['M13.2 6.400a2.9 2.9 0 1 1 5.6 0z', 'M10.4 16c-1-6.3 2-9.2 5.6-9.200s6.6 2.9 5.6 9.200c-.8-3-2.6-4.9-5.6-5-3 .1-4.8 2-5.6 5z'],
  long: ['M9.2 24c-.6-4 .2-7 .2-9.6 0-5 2.9-7.8 6.6-7.800s6.6 2.8 6.6 7.800c0 2.6.8 5.6.2 9.600z', 'M10.7 15.200c-.3-5 2.2-7.4 5.3-7.400s5.6 2.4 5.3 7.400c-2.6-.6-4.8-2-6-4-.8 1.9-2.4 3.4-4.6 4z'],
  fringe: ['M9.6 20.500c-.5-2-.3-4.2-.3-6 0-5 3-7.9 6.7-7.900s6.7 2.9 6.7 7.900c0 1.8.2 4-.3 6z', 'M10.6 14c.2-4.2 2.4-6.3 5.4-6.300s5.2 2.1 5.4 6.300z'],
  curls: ['M9 17a3 3 0 0 1-.4-4.600A3.2 3.2 0 0 1 11 8a3.6 3.6 0 0 1 5-2.200A3.6 3.6 0 0 1 21 8a3.2 3.2 0 0 1 2.4 4.400A3 3 0 0 1 23 17z', 'M10.8 14c.3-3.5 2.3-5 5.2-5s4.9 1.5 5.2 5c-1.5-.2-2.5-1-3-2-1.5 1-4 1.2-5 .2-.4.9-1.2 1.6-2.4 1.800z'],
  beard: ['', 'M10.6 15.500c-.7-6 2.2-8.7 5.4-8.700s6.1 2.7 5.4 8.700c-.5-2-1.3-3.6-2-4.3-2 .5-4.8.5-6.8 0-.7.7-1.5 2.3-2 4.300z'],
}

export function face(id, name = '') {
  const [ground, skin, hair, top, cut] = FACES[id] ?? FACES.ines
  const [back, front] = HAIR[cut]
  return html`<svg class="face" viewBox="0 0 32 32" role="img" aria-label="${name}">
    <rect width="32" height="32" fill="${ground}" />
    <path d="${back}" fill="${hair}" />
    <path d="M5.5 33c0-6 4.5-9 10.5-9s10.5 3 10.5 9z" fill="${top}" />
    <path d="M13.6 19h4.800v5a2.4 2.4 0 0 1-4.8 0z" fill="${skin}" style="filter: brightness(.9)" />
    <ellipse cx="16" cy="15.5" rx="5.2" ry="6.1" fill="${skin}" />
    ${cut === 'beard' && html`<path d="M10.9 15.500c0 4.5 2 7.2 5.1 7.200s5.1-2.7 5.1-7.200c-1 2.2-2.6 2.8-5.1 2.800s-4.1-.6-5.1-2.800z" fill="${hair}" />`}
    <path d="${front}" fill="${hair}" />
  </svg>`
}

export function ago(at) {
  const minutes = Math.floor((Date.now() - at) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / (24 * 60))}d`
}

export const money = value => `$${value.toLocaleString('en-US')}`

/** Hands an element its new markup only when it changed, so nothing on the page restarts its animation. */
export function draw(element, markup) {
  const text = String(markup)
  if (element.drawn === text) return false
  element.innerHTML = element.drawn = text
  return true
}
