/**
 * The one element everything evertake draws in the page lives in: the cursor and its rings, what it carries,
 * annotations and spec marks. A modal `<dialog>`, a popover and a fullscreen element are drawn in the browser's top
 * layer, above any z-index, so this is a popover too, and it goes back on top whenever another one opens.
 *
 * `window.__demoDraw(className, html)` adds an element to it, creating it the first time, and
 * `window.__demoStyle(css)` adds styles to the page. The other in-page scripts draw with these two.
 */
export const layerScript = `
(() => {
  if (window.__demoDraw) return
  const style = window.__demoStyle = (css) => {
    document.documentElement.appendChild(document.createElement('style')).textContent = css
  }
  let layer
  const raise = () => {
    if (!layer?.isConnected) return
    if (layer.matches(':popover-open')) layer.hidePopover()
    layer.showPopover()
  }
  const top = () => {
    if (layer?.isConnected) return layer
    if (!layer) {
      style('#demo-layer::backdrop { display: none !important; }')
      layer = document.createElement('div')
      layer.id = 'demo-layer'
      layer.popover = 'manual'
      // From scratch: neither the browser's popover box nor the page's own styles apply.
      layer.style.cssText = 'all: initial !important; display: block !important; position: fixed !important; ' +
        'inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important;'
    }
    document.documentElement.appendChild(layer)
    raise()
    return layer
  }
  window.__demoDraw = (className, html) => {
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
