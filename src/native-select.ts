/**
 * The list of a native `<select>`, drawn in the page. The browser draws the real one in a window of its own, which
 * a screenshot misses or catches out of date, so while filming the press is kept from opening it and this one shows.
 */

/** The list's selector; each option in it carries its value in `data-value`. */
export const NATIVE_LIST = '#demo-select-list'

/** Runs on the `<select>`: its next press shows the list, under it or over it where there is more room. */
export function listScript(element: Element) {
  const select = element as HTMLSelectElement
  const show = (event: Event) => {
    event.preventDefault()
    select.focus()
    document.querySelector('#demo-select-list')?.remove()
    const from = getComputedStyle(select)
    const box = select.getBoundingClientRect()
    // Dark when the select's text is light.
    const [r = 0, g = 0, b = 0] = (from.color.match(/[\d.]+/g) ?? []).map(Number)
    const dark = /^rgb/.test(from.color) && (r * 299 + g * 587 + b * 114) / 1000 > 140
    // In a shadow root, where the page's styles don't reach, as everything else evertake draws is.
    const host = document.createElement('div')
    host.id = 'demo-select-list'
    host.style.cssText = 'all:initial !important;display:block !important;position:absolute !important'
    // Inside a modal dialog or a popover, or it would be drawn under it.
    const parent = select.closest('dialog[open], [popover]') ?? document.body
    // The list is scaled with the page, as the browser's is, but the select's box is in the window's pixels.
    const zoom = parent.currentCSSZoom ?? 1
    const list = document.createElement('div')
    const root = host.attachShadow({ mode: 'open' })
    root.append(list)
    window.__demoClock?.watch(root)
    const paint = dark
      ? ['#26262a', '#f4f4f5', '#ffffff24', '#ffffff1f']
      : ['#ffffff', '#18181b', '#00000024', '#0000000f']
    list.style.cssText = `position:fixed;z-index:2147483645;box-sizing:border-box;left:${box.left / zoom}px;min-width:${box.width / zoom}px;
      max-height:300px;overflow:hidden;padding:4px;border-radius:9px;background:${paint[0]};color:${paint[1]};
      border:1px solid ${paint[2]};box-shadow:0 10px 30px #0000002e;font:${from.font};direction:${from.direction};text-align:start`
    const picked = select.selectedIndex
    for (const [index, option] of [...select.options].entries()) {
      if (option.hidden) continue
      const row = document.createElement('div')
      row.dataset.value = option.value
      row.textContent = option.label
      row.style.cssText = `padding:7px 26px 7px 10px;border-radius:6px;white-space:nowrap;cursor:default;opacity:${option.disabled ? 0.45 : 1};
        background:${index === picked ? paint[3] : 'none'}`
      row.addEventListener('mouseenter', () => {
        for (const other of list.children) (other as HTMLElement).style.background = other === row ? (paint[3] ?? '') : 'none'
      })
      // The field keeps the focus, as it does under the browser's own list.
      row.addEventListener('mousedown', down => down.preventDefault())
      list.append(row)
    }
    parent.append(host)
    const { height } = list.getBoundingClientRect()
    const below = box.bottom + 4 + height <= innerHeight || box.top < height + 4
    list.style.top = `${(below ? box.bottom + 4 : box.top - 4 - height) / zoom}px`
  }
  select.addEventListener('mousedown', show, { capture: true, once: true })
}
