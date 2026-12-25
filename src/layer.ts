/**
 * The one element everything evertake draws in the page lives in: the cursor and its rings, what it carries,
 * annotations and spec marks. A modal `<dialog>`, a popover and a fullscreen element are drawn in the browser's top
 * layer, above any z-index, so this is a popover too, and it goes back on top whenever another one opens.
 *
 * It is a shadow root, so no rule of the page reaches in: a reset such as `svg { max-width: 100% }` made the cursor
 * vanish. `window.__demoDraw(className, html)` adds an element to it, putting it in the page the first time, and
 * `window.__demoStyle(css)` adds styles to it. The other in-page scripts draw with these two, and look things up in
 * `window.__demoLayer`, the root. A part of the page (a dragged card) goes in the host, `__demoLayer.host`, for a `<slot>`.
 */
export const layerScript = `
(() => {
  if (window.__demoDraw) return
  const layer = document.createElement('div')
  layer.id = 'demo-layer'
  layer.popover = 'manual'
  // From scratch: neither the browser's popover box nor the page's own styles apply.
  layer.style.cssText = 'all: initial !important; display: block !important; position: fixed !important; ' +
    'inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; ' +
    'direction: ltr !important; unicode-bidi: isolate !important;' // "all" leaves these two out
  const root = window.__demoLayer = layer.attachShadow({ mode: 'open' })
  window.__demoClock?.watch(root)
  window.__demoStyle = (css) => {
    root.appendChild(document.createElement('style')).textContent = css
  }
  window.__demoStyle(':host::backdrop { display: none !important; }')
  const raise = () => {
    if (!layer.isConnected) return
    if (layer.matches(':popover-open')) layer.hidePopover()
    layer.showPopover()
  }
  const top = () => {
    if (!layer.isConnected) {
      document.documentElement.appendChild(layer)
      raise()
    }
    return root
  }
  window.__demoDraw = (className, html) => {
    // A page with a zoom on its root would scale the layer, and all in it would be off its place.
    layer.style.setProperty('zoom', 1 / (document.documentElement.currentCSSZoom ?? 1), 'important')
    const el = document.createElement('div')
    el.className = className
    el.innerHTML = html
    return top().appendChild(el)
  }
  // Fired for dialogs and popovers alike, however they were opened, before the next frame. They don't bubble.
  window.addEventListener('toggle', (e) => {
    if (e.newState === 'open' && e.target !== layer) raise()
  }, true)
  window.addEventListener('fullscreenchange', raise, true)
})()
`
