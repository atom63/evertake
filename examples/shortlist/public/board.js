// The roadmap: a column per status, cards moved with pointer events. The held card follows the pointer, a gap opens
// where it would land, and the cards around it slide out of the way.
import { html, icon, mark } from './ui.js'

const EASE = 'cubic-bezier(.2, .9, .25, 1)'

export const boardView = (requests, statuses, faces) => html`<div class="board">
  ${Object.entries(statuses).map(([status, label]) => {
    const cards = requests.filter(request => request.status === status)
    return html`<section class="column" data-column="${status}" aria-label="${label}">
      <h2>${mark(status)}${label}<small>${cards.length}</small></h2>
      <div class="cards">${cards.map(request => html`<button class="card" data-card="${request.id}">
        <span class="tag" data-tag="${request.tag}">${request.tag}</span>
        <b>${request.title}</b>
        <span class="foot"><span class="votes">${icon('up')}${request.votes}</span>${faces(request.voters)}</span>
      </button>`)}</div>
    </section>`
  })}
</div>`

/** Moves the elements from where `change` found them to where it left them. */
function slide(elements, change) {
  const before = elements.map(element => element.getBoundingClientRect())
  change()
  elements.forEach((element, i) => {
    const now = element.getBoundingClientRect()
    const [x, y] = [before[i].left - now.left, before[i].top - now.top]
    if (x || y) element.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { duration: 260, easing: EASE })
  })
}

/** Dots thrown from a point, for a request that ships. */
function burst(x, y) {
  const dots = document.createElement('div')
  dots.className = 'burst'
  dots.style.translate = `${x}px ${y}px`
  for (let i = 0; i < 18; i += 1) {
    const dot = document.createElement('i')
    const angle = (i / 18) * Math.PI * 2 + (i % 3) * 0.12
    const far = 46 + ((i * 37) % 50)
    dot.style.setProperty('--hue', i % 4)
    dot.animate(
      [
        { transform: 'translate(0, 0) scale(.4)', opacity: 1 },
        { transform: `translate(${Math.cos(angle) * far}px, ${Math.sin(angle) * far}px) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${Math.cos(angle) * far * 1.12}px, ${Math.sin(angle) * far + 26}px) scale(0)`, opacity: 0 },
      ],
      { duration: 850 + (i % 5) * 70, easing: 'cubic-bezier(.12, .8, .3, 1)', fill: 'both' }
    )
    dots.append(dot)
  }
  document.body.append(dots)
  setTimeout(() => dots.remove(), 1300)
}

export function enableDrag(root, { onMove, onOpen }) {
  let held = null

  root.addEventListener('pointerdown', event => {
    const card = event.target.closest('.card')
    // A finger scrolls the page; on a phone a card opens, and its status menu moves it.
    if (!card || held || event.button !== 0 || event.pointerType === 'touch') return
    event.preventDefault()
    held = { card, from: card.closest('.column'), x: event.clientX, y: event.clientY, box: card.getBoundingClientRect(), gap: null, tilt: 0 }
  })

  function lift() {
    const { card, box } = held
    const gap = document.createElement('div')
    gap.className = 'gap'
    gap.style.height = `${box.height}px`
    card.before(gap)
    held.gap = gap
    held.home = card.nextElementSibling
    Object.assign(card.style, { width: `${box.width}px`, left: `${box.left}px`, top: `${box.top}px` })
    card.toggleAttribute('data-held', true)
    document.body.append(card)
  }

  addEventListener('pointermove', event => {
    if (!held) return
    const [dx, dy] = [event.clientX - held.x, event.clientY - held.y]
    if (!held.gap) {
      if (Math.hypot(dx, dy) < 5) return
      lift()
    }
    const { card, gap } = held
    held.tilt += (Math.max(-5, Math.min(5, (event.clientX - (held.lastX ?? event.clientX)) * 0.7)) - held.tilt) * 0.18
    held.lastX = event.clientX
    card.style.translate = `${dx}px ${dy}px`
    card.style.rotate = `${held.tilt}deg`

    const columns = [...root.querySelectorAll('.column')]
    const over = columns.find(column => {
      const { left, right, top, bottom } = column.getBoundingClientRect()
      return event.clientX >= left && event.clientX <= right && event.clientY >= top - 40 && event.clientY <= bottom + 40
    })
    for (const column of columns) column.toggleAttribute('data-over', column === over)
    if (!over) return
    const middle = held.box.top + dy + held.box.height / 2
    const cards = [...over.querySelectorAll('.card')]
    // Measured where they will rest, not where a slide has them now.
    const next = cards.find(other => other.offsetTop + other.offsetHeight / 2 + over.getBoundingClientRect().top > middle) ?? null
    if (gap.parentElement === over.querySelector('.cards') && gap.nextElementSibling === next) return
    slide([...root.querySelectorAll('.card')], () => over.querySelector('.cards').insertBefore(gap, next))
  })

  function drop() {
    if (!held) return
    const { card, gap, from, box } = held
    held = null
    for (const column of root.querySelectorAll('.column')) column.removeAttribute('data-over')
    const id = Number(card.dataset.card)
    if (!gap) return onOpen(id)
    const column = gap.closest('.column')
    const next = gap.nextElementSibling
    const to = gap.getBoundingClientRect()
    card.animate(
      [{ translate: card.style.translate, rotate: card.style.rotate }, { translate: `${to.left - box.left}px ${to.top - box.top}px`, rotate: '0deg' }],
      { duration: 240, easing: EASE, fill: 'forwards' }
    )
    card.toggleAttribute('data-landing', true)
    setTimeout(() => {
      card.remove()
      const status = column.dataset.column
      const shipped = status === 'shipped' && from !== column
      root.querySelector('main').drawn = '' // the drag moved nodes itself: draw the board again
      onMove(id, status, next ? Number(next.dataset.card) : null)
      const landed = root.querySelector(`[data-card="${id}"]`)
      if (!shipped || !landed) return
      landed.toggleAttribute('data-shipped', true)
      const heading = landed.closest('.column').querySelector('.mark')
      heading.toggleAttribute('data-draw', true)
      const at = landed.getBoundingClientRect()
      burst(at.left + at.width / 2, at.top + at.height / 2)
    }, 240)
  }
  addEventListener('pointerup', drop)
  addEventListener('pointercancel', drop)
  // The keyboard presses a card like any button; a mouse press is handled above.
  root.addEventListener('click', event => {
    const card = event.target.closest('.card')
    if (card && (event.detail === 0 || matchMedia('(pointer: coarse)').matches)) onOpen(Number(card.dataset.card))
  })
}
