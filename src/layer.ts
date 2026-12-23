/**
 * The one element everything evertake draws in the page lives in: the cursor and its rings, what it carries,
 * annotations and spec marks. A modal `<dialog>`, a popover and a fullscreen element are drawn in the browser's top
 * layer, above any z-index, so this is a popover too, and it goes back on top whenever another one opens.
 *
 * `window.__demoLayer()` returns it, creating it the first time.
 */
export const layerScript = `
(() => {
  if (window.__demoLayer) return
  let layer
  const raise = () => {
    if (!layer?.isConnected) return
    if (layer.matches(':popover-open')) layer.hidePopover()
    layer.showPopover()
  }
  window.__demoLayer = () => {
    if (layer?.isConnected) return layer
    if (!layer) {
      const style = document.createElement('style')
      style.textContent = '#demo-layer::backdrop { display: none !important; }'
      document.head.appendChild(style)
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
  // Fired for dialogs and popovers alike, however they were opened, before the next frame. They don't bubble.
  window.addEventListener('toggle', (e) => {
    if (e.newState === 'open' && e.target !== layer) raise()
  }, true)
  window.addEventListener('fullscreenchange', raise, true)
})()
`
