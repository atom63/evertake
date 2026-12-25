/**
 * Spec marks for the spec style: a dashed box around the element being changed, hairline guides across the
 * frame at its edges and a mono label ("shift 0 → 1"). They follow the element while the page scrolls and are
 * drawn in the page, so camera push-ins magnify them with the control.
 */
export const specScript = (ease: string) => `
(() => {
  if (window.__demoSpec) return
  window.__demoStyle(\`
    .demo-spec { --pink: rgb(255 92 138); position: fixed; inset: 0; z-index: 2147483645; pointer-events: none; animation: demo-spec-in .35s ${ease} both; }
    .demo-spec[data-out] { animation: demo-spec-out .25s ease-in both; }
    .demo-spec > * { position: absolute; }
    .demo-spec > u { opacity: .45; border: 0 solid var(--pink); }
    .demo-spec > u:nth-child(-n + 2) { left: 0; right: 0; border-top-width: 1px; }
    .demo-spec > u:nth-child(n + 3) { top: 0; bottom: 0; border-left-width: 1px; }
    .demo-spec[data-bare] > u { display: none; }
    .demo-spec > i { border: 1px dashed var(--pink); border-radius: 6px; }
    .demo-spec > b { unicode-bidi: plaintext; font: 500 12px/1 ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', monospace;
      color: var(--pink); white-space: nowrap; letter-spacing: .02em; padding: 4px 6px; border-radius: 4px;
      background: rgb(16 16 18 / .92); box-shadow: 0 0 0 1px rgb(255 92 138 / .35); transform: translateY(-50%); }
    @keyframes demo-spec-in { from { opacity: 0 } to { opacity: 1 } }
    @keyframes demo-spec-out { to { opacity: 0 } }
  \`)
  const marks = new Map()
  const targetOf = (id) => document.querySelector('[data-demo-spec="' + id + '"]')
  const place = () => {
    for (const [id, mark] of marks) {
      const target = targetOf(id)
      if (!target) continue
      const r = target.getBoundingClientRect()
      const pad = 4
      const x = r.left - pad, y = r.top - pad, width = r.width + pad * 2, height = r.height + pad * 2
      // The label sits on the box's centre line, outside it: to the right if it fits, else to the left.
      const label = mark.lastChild.offsetWidth
      const right = x + width + 10
      const left = right + label < window.innerWidth - 8 ? right : Math.max(8, x - 10 - label)
      const spots = [{ top: y }, { top: y + height }, { left: x }, { left: x + width }, { left: x, top: y, width, height },
        { left, top: y + height / 2 }]
      spots.forEach((spot, i) => {
        for (const side in spot) mark.children[i].style[side] = spot[side] + 'px'
      })
    }
    requestAnimationFrame(place)
  }
  requestAnimationFrame(place)
  window.__demoSpec = {
    add(id, text, guides) {
      const mark = window.__demoDraw('demo-spec', '<u></u><u></u><u></u><u></u><i></i><b></b>')
      mark.toggleAttribute('data-bare', !guides)
      mark.lastChild.textContent = text
      marks.set(id, mark)
    },
    clear() {
      for (const [id, mark] of marks) {
        mark.setAttribute('data-out', '')
        setTimeout(() => mark.remove(), 300)
        targetOf(id)?.removeAttribute('data-demo-spec')
      }
      marks.clear()
    },
  }
})()
`
