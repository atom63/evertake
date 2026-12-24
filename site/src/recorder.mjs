// The recorder as HTML: rendered blocks (public/a), with type, ticks and screens drawn on top.
// Positions come from layout.json, which render/layout.py also gives to the renderer, so the two always line up.
// `d` is the desktop recorder and `m` the phone one: the same blocks, stacked differently.
import { readFileSync } from 'node:fs'

export const LAYOUT = JSON.parse(readFileSync(new URL('./layout.json', import.meta.url), 'utf8'))
/** The counter's digits, 5 × 7 dots. */
export const DIGITS = {
  0: '01110 10001 10001 10001 10001 10001 01110',
  1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00110 01000 10000 11111',
  3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010',
  5: '11111 10000 11110 00001 00001 10001 01110',
  6: '01110 10000 10000 11110 10001 10001 01110',
  7: '11111 00001 00010 00100 00100 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00001 01110'
}

const pc = n => n.toFixed(3) + '%'
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('')

/** Where a block [x, z, width, height] sits in the recorder's own box, as CSS. */
function box(kind, [x, z, w, h]) {
  const v = LAYOUT[kind].view
  return `left:${pc(((x - w / 2 - v[0]) / v[2]) * 100)};top:${pc(((v[1] + v[3] - z - h / 2) / v[3]) * 100)};width:${pc((w / v[2]) * 100)};height:${pc((h / v[3]) * 100)}`
}

const UNLIT = `<svg class="off" viewBox="0 0 220 120" width="100%" height="100%" aria-hidden="true">${times(22, x => times(12, y => `<circle cx="${x * 10 + 5}" cy="${y * 10 + 5}" r="3.9"/>`))}</svg>`

function dots(text) {
  const lit = [...text]
    .map((digit, k) =>
      DIGITS[digit]
        .split(' ')
        .map((row, y) =>
          [...row]
            .map((on, x) =>
              on === '1' ? `<circle cx="${(x + 2 + k * 6) * 10 + 5}" cy="${(y + 2) * 10 + 5}" r="3.9"/>` : ''
            )
            .join('')
        )
        .join('')
    )
    .join('')
  return `<svg viewBox="0 0 220 120" width="100%" height="100%" fill="#fff" role="img" aria-label="${text}">${lit}</svg>`
}

/** The counter block with a fixed number on it. */
export const counterFace = (text, top = 21) =>
  `<div class="mx" style="left:10%;top:${top}%;width:80%;height:43.6%">${UNLIT}<div>${dots(text)}</div></div>`

const GLYPHS = {
  take: c => `<circle r=".27" fill="${c}"/>`,
  play: c =>
    `<g class="pl"><path d="M-.2-.28L.3 0L-.2 .28Z" fill="${c}"/></g><g class="pa"><path d="M-.24-.26h.17v.52h-.17ZM.07-.26h.17v.52h-.17Z" fill="${c}"/></g>`,
  compare: c =>
    `<path d="M-.36-.22H.36V.22H-.36Z" fill="none" stroke="${c}" stroke-width=".06"/><path d="M0-.22H.36V.22H0Z" fill="${c}"/>`,
  post: c => `<path d="M-.22 .24L.22-.2M-.14-.22H.23V.16" fill="none" stroke="${c}" stroke-width=".075"/>`
}
/** Each key's name on the key, and what a screen reader hears, which has to start with the same word. */
const KEYS = {
  take: ['take', 'take: show the next look'],
  play: ['play', 'play'],
  compare: ['compare', 'compare before and after'],
  post: ['export', 'export']
}

/** The picture and word on a key, centred in its dish. */
export function keyFace(name, unit = 3.75) {
  const c = name === 'take' ? '#fff' : '#e4e4e1'
  return `<svg class="lb" viewBox="-1.875 -1.875 3.75 3.75" aria-hidden="true"><g transform="translate(0 -.3) scale(${unit / 3.75 < 1.2 ? 1 : 1.05})">${GLYPHS[name](c)}</g><text y=".42" font-size=".37" fill="${c}" text-anchor="middle">${KEYS[name][0]}</text></svg>`
}

export const dialNumbers = () =>
  `<svg class="lb nm" viewBox="-1.875 -1.875 3.75 3.75" aria-hidden="true">${times(5, i => {
    const a = ((-60 + i * 30) * Math.PI) / 180
    return `<text x="${(Math.sin(a) * 1.56).toFixed(3)}" y="${(-Math.cos(a) * 1.56 + 0.11).toFixed(3)}" font-size=".33" text-anchor="middle">${i + 1}</text>`
  })}</svg>`

/** The arm's ruler. `only` draws it for the arm on its own, not on the recorder. */
export function armFace(kind, only = false) {
  const { view: v, tick, t } = LAYOUT[kind]
  const [t0, t1, tz] = tick
  const a = t.arm
  const viewBox = only ? [a[0] - a[2] / 2, -a[1] - a[3] / 2, a[2], a[3]] : [v[0], -(v[1] + v[3]), v[2], v[3]]
  const marks = times(91, i => {
    const x = t0 + ((t1 - t0) * i) / 90
    const l = ((i % 10 ? 0.17 : 0.36) * a[3]) / 1.6
    const label =
      i % 20 === 0 && i < 81
        ? `<text x="${(x + 0.09).toFixed(3)}" y="${(-tz - l - 0.06).toFixed(3)}" font-size="${kind === 'd' ? 0.3 : 0.48}">0:0${i / 10}</text>`
        : ''
    return `<path d="M${x.toFixed(3)} ${(-tz).toFixed(3)}v${(-l).toFixed(3)}"/>${label}`
  })
  return `<svg class="tk" viewBox="${viewBox.join(' ')}" aria-hidden="true">${marks}</svg>`
}

/** Where the red line stands on the arm at `seconds`. */
export function headAt(kind, seconds, only = false) {
  const { view: v, tick, t } = LAYOUT[kind]
  const a = t.arm
  const x = tick[0] + (seconds / 9) * (tick[1] - tick[0])
  if (only) return `left:${pc(((x + 7.8) / 15.6) * 100)}`
  return `left:${pc(((x - v[0]) / v[2]) * 100)};top:${pc(((v[1] + v[3] - a[1] - a[3] * 0.42) / v[3]) * 100)};height:${pc(((a[3] * 0.84) / v[3]) * 100)}`
}

/** The whole recorder. `still` is for pictures: no controls, and `still` names the frame on its screen. */
export function recorder(kind, { still, style = '' } = {}) {
  const J = LAYOUT[kind]
  const { t: T, view: v, u, pivot, video: V } = J
  const img = name => `<img src="a/${name}-${kind}.webp" alt="">`
  const key = name => {
    const [x, z, w, h] = T[name]
    const left = x - w / 2 - v[0]
    const top = v[1] + v[3] - z - h / 2
    // the pressed key is a cut-out of the render with every key down
    const cut = `--sp:${pc((left / (v[2] - w)) * 100)} ${pc((top / (v[3] - h)) * 100)}/${pc((v[2] / w) * 100)} ${pc((v[3] / h) * 100)}`
    const css = `${box(kind, T[name])};${cut}`
    return still
      ? `<div class="key" style="${css}">${keyFace(name, u)}</div>`
      : `<button class="key ${name}" aria-label="${KEYS[name][1]}" style="${css}"><i class="sp"></i>${keyFace(name, u)}</button>`
  }
  const [cx, cz] = T.counter
  const s = T.screen
  const under = [s[1] - s[3] / 2 + 0.25, V[1] - V[3] / 2]
  const strip = `${box(kind, [V[0], (under[0] + under[1]) / 2 + 0.03, V[2], under[1] - under[0]])};font-size:${(((kind === 'd' ? 0.42 : 0.58) / v[2]) * 100).toFixed(3)}cqw`
  const mw = u * 0.8
  const range = 'aria-label="time, in seconds" aria-valuemin="0" aria-valuemax="8.7"'
  return `<div class="dev ${kind}"${still ? '' : ` data-k="${kind}"`} style="aspect-ratio:${v[2]}/${v[3].toFixed(4)};--ang:${-J.ang}deg;--piv:${pc(((pivot[0] - v[0]) / v[2]) * 100)} ${pc(((v[1] + v[3] - pivot[1]) / v[3]) * 100)};${style}" role="group" aria-label="The evertake recorder from the front">
${img('body')}
<div class="glass" style="${box(kind, V)}">${still ? `<img src="${still}" alt="">` : ''}</div>
<div class="strip" style="${strip}"><span>evertake</span><span class="lk">glass, after</span></div>
<div class="mx" style="${box(kind, [cx, cz + u * 0.07, mw, (mw * 120) / 220])}">${UNLIT}<div>${still ? dots('001') : ''}</div></div>
<div class="ct" style="${box(kind, [cx, cz - u * 0.27, mw * 0.84, 0.6])};font-size:${(((0.37 * u) / 3.75 / v[2]) * 100).toFixed(3)}cqw">take</div>
<div class="nb" style="${box(kind, T.dial)}">${dialNumbers()}</div>
<div class="knob"${still ? '' : ' role="slider" tabindex="0" aria-label="look" aria-valuemin="1" aria-valuemax="5" aria-valuenow="1"'} style="${box(kind, [T.dial[0], T.dial[1], u * 0.7, u * 0.7])};--r:-60deg"><i></i></div>
${Object.keys(KEYS).map(key).join('\n')}
<div class="arm">${img('arm')}${armFace(kind)}${still ? '' : `<div class="hit" role="slider" tabindex="0" ${range} aria-valuenow="0" style="${box(kind, [(J.tick[0] + J.tick[1]) / 2, T.arm[1], J.tick[1] - J.tick[0] + 0.6, T.arm[3]])}"></div>`}<i class="head" style="${headAt(kind, 6)}"></i></div></div>`
}

/** The icon drawn flat, for 40 px and under: the same crop as the render, without ticks, and heavier lines below 24 px. */
export function mark(px) {
  const small = px < 24
  return `<svg class="mk" viewBox="-4.9 -3.75 6.8 6.8" width="${px}" height="${px}" aria-hidden="true"><clipPath id="mk${px}"><rect x="-4.9" y="-3.75" width="6.8" height="6.8" rx="1.53"/></clipPath><g clip-path="url(#mk${px})"><rect x="-5" y="-4" width="8" height="8" fill="#c4c4c1"/><g transform="rotate(-10 -3.33 -2.02)"><rect x="-4.35" y="-3.04" width="8.7" height="2.04" rx="1.02" fill="#29292a"/>${small ? '' : '<circle cx="-3.33" cy="-2.02" r=".46" fill="#e6e6e3"/>'}<rect x="${small ? 0.1 : 0.3}" y="-2.8" width="${small ? 0.62 : 0.4}" height="1.56" rx=".2" fill="#f0392f"/></g><rect x="-4.35" y="-.8" width="8.7" height="9" rx="1.05" fill="#d32a25"/><circle cy="3.55" r="${small ? 3.2 : 3.28}" fill="none" stroke="#140403" stroke-width="${small ? 0.6 : 0.42}"/></g></svg>`
}
