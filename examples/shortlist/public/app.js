import { boardView, enableDrag } from './board.js'
import { ago, draw, face, html, icon, mark, money } from './ui.js'

const STATUSES = { new: 'New', planned: 'Planned', building: 'Building', shipped: 'Shipped' }
const TAGS = ['Calendar', 'Payments', 'Clients', 'Integrations', 'Mobile']
const $ = (selector, root = document) => root.querySelector(selector)
const [app, layer, toasts] = ['#app', '#layer', '#toasts'].map(id => $(id))

const state = {
  data: null,
  route: location.pathname,
  filter: 'all',
  open: null, // the request in the side panel
  menu: false, // its status menu, and the row the arrow keys are on
  at: 0,
  fresh: null, // the request that just came in, for its entrance
  layer: null, // 'palette' or 'form'
  query: '',
  form: { title: '', details: '', tag: TAGS[0], customer: null },
}
const set = change => {
  Object.assign(state, change)
  render()
}
const find = id => state.data.requests.find(request => request.id === id)
const person = id => state.data.customers.find(customer => customer.id === id)

async function api(method, path, body) {
  const response = await fetch(path, { method, body: body && JSON.stringify(body) })
  if (response.status === 401) {
    location.href = '/login'
    return new Promise(() => {})
  }
  const value = await response.json()
  if (!response.ok) throw new Error(value.error)
  return value
}

const faces = (ids, most = 3) => html`<span class="faces">${ids.slice(0, most).map(id => face(id, person(id)?.name))}</span>`

function toast(content) {
  const element = document.createElement('div')
  element.className = 'toast'
  element.innerHTML = content
  toasts.replaceChildren(element)
  setTimeout(() => element.setAttribute('data-out', ''), 4200)
  setTimeout(() => element.remove(), 4600)
}

/** Shows the change at once, then saves it; puts it back if the server says no. */
async function change(id, patch) {
  const request = find(id)
  const { status, voted, votes } = request
  if (patch.voted !== undefined && patch.voted !== voted) Object.assign(request, { voted: patch.voted, votes: votes + (patch.voted ? 1 : -1) })
  if (patch.status) request.status = patch.status
  if (patch.before !== undefined) {
    const { requests } = state.data
    requests.splice(requests.indexOf(request), 1)
    const at = requests.findIndex(other => other.id === patch.before)
    requests.splice(at < 0 ? requests.length : at, 0, request)
  }
  render()
  if (patch.status && patch.status !== status)
    toast(
      patch.status === 'shipped'
        ? html`${faces(request.voters, 4)}<p><b>Shipped</b>${request.votes} people will hear about it</p>`
        : html`${mark(patch.status)}<p><b>Moved to ${STATUSES[patch.status]}</b>${request.title}</p>`
    )
  try {
    await api('PATCH', `/api/requests/${id}`, patch)
  } catch (error) {
    state.data = await api('GET', '/api/data')
    render()
    toast(html`<p><b>That didn’t save</b>${error.message}</p>`)
  }
}

// ---- Pages

const sidebar = () => {
  const { user, workspace, requests } = state.data
  const link = (href, name, label, count) => html`<a href="${href}" ${state.route === href && html`aria-current="page"`}>
    ${icon(name)}<span>${label}</span>${count !== undefined && html`<small>${count}</small>`}</a>`
  return html`
    <a class="brand" href="/"><img src="/logo.svg" alt="" width="28" height="28" /><span>Shortlist<small>${workspace}</small></span></a>
    <nav>
      ${link('/', 'inbox', 'Requests', requests.filter(({ status }) => status === 'new').length)}
      ${link('/roadmap', 'roadmap', 'Roadmap')}
    </nav>
    <div class="me">${face(user.id, user.name)}<span>${user.name}<small>${user.role}</small></span>
      <button class="quiet" data-do="logout" aria-label="Sign out" title="Sign out">${icon('out')}</button></div>`
}

const topbar = title => html`<header class="top">
  <h1>${title}</h1>
  <button class="search" data-do="palette">${icon('search')}<span>Search or run a command</span><kbd>⌘K</kbd></button>
  <button class="primary" data-do="form">${icon('plus')}<span>New request</span></button>
</header>`

const vote = ({ id, votes, voted, title }) => html`<button class="vote" data-vote="${id}" aria-pressed="${voted}" aria-label="Vote for ${title}">
  ${icon('up')}<b>${votes}</b></button>`

const row = request => html`<li class="row" data-id="${request.id}" ${request.id === state.open && html`data-open`} ${request.id === state.fresh && html`data-fresh`}>
  ${vote(request)}
  <button class="what" data-open-request="${request.id}">
    <span class="title">${mark(request.status)}<b>${request.title}</b></span>
    <span class="excerpt">${request.details || 'No details yet'}</span>
  </button>
  <span class="tag" data-tag="${request.tag}">${request.tag}</span>
  ${faces(request.voters)}
  <span class="mrr">${money(request.mrr)}<small>/mo</small></span>
  <time>${ago(request.at)}</time>
</li>`

const requestsView = () => {
  const { requests } = state.data
  // Newest first; the stored order is the roadmap's.
  const shown = requests.filter(({ status }) => state.filter === 'all' || status === state.filter).sort((a, b) => b.at - a.at)
  const tab = (id, label) => html`<button data-filter="${id}" aria-pressed="${state.filter === id}">
    ${id !== 'all' && mark(id)}${label}<small>${id === 'all' ? requests.length : requests.filter(({ status }) => status === id).length}</small></button>`
  return html`${topbar('Requests')}
    <div class="filters">${tab('all', 'All')}${Object.entries(STATUSES).map(([id, label]) => tab(id, label))}</div>
    ${shown.length ? html`<ul class="rows">${shown.map(row)}</ul>` : html`<p class="empty">Nothing here. Requests you move to ${STATUSES[state.filter]} show up in this list.</p>`}`
}

const detail = () => {
  const request = find(state.open)
  if (!request) return ''
  return html`<article aria-label="${request.title}">
    <div class="bar"><span>#${request.id}</span><button class="quiet" data-do="close" aria-label="Close">${icon('close')}</button></div>
    <h2>${request.title}</h2>
    <div class="facts">
      <button class="status" data-do="menu" aria-haspopup="menu" aria-expanded="${state.menu}">${mark(request.status)}${STATUSES[request.status]}${icon('chevron')}</button>
      <span class="tag" data-tag="${request.tag}">${request.tag}</span>
      ${state.menu && html`<div class="menu" role="menu">${Object.entries(STATUSES).map(([id, label], i) => html`
        <button role="menuitem" data-status="${id}" ${i === state.at && html`data-at`}>${mark(id)}${label}${id === request.status && icon('check')}</button>`)}</div>`}
    </div>
    <p class="quote">${request.details || 'No details yet.'}</p>
    <dl><div><dt>Votes</dt><dd>${request.votes}</dd></div><div><dt>Revenue asking</dt><dd>${money(request.mrr)}<small>/mo</small></dd></div></dl>
    <h3>Asked by</h3>
    <ul class="people">${request.voters.map(person).map(({ id, name, company, mrr }) => html`<li>${face(id, name)}<span>${name}<small>${company}</small></span><em>${money(mrr)}</em></li>`)}</ul>
  </article>`
}

// ---- The command palette and the form

function results() {
  const words = state.query.toLowerCase().split(/\s+/).filter(Boolean)
  const match = text => words.every(word => text.toLowerCase().includes(word))
  const commands = [
    { label: 'New request', icon: 'plus', key: 'C', run: () => openLayer('form') },
    state.route === '/roadmap'
      ? { label: 'Go to Requests', icon: 'inbox', run: () => go('/') }
      : { label: 'Go to Roadmap', icon: 'roadmap', run: () => go('/roadmap') },
  ].filter(({ label }) => match(label))
  const requests = state.data.requests
    .filter(({ title, tag }) => match(`${title} ${tag}`))
    .slice(0, words.length ? 6 : 4)
    .map(request => ({ label: request.title, request, run: () => set({ open: request.id, menu: false }) }))
  return words.length ? [...requests, ...commands] : [...commands, ...requests]
}

const palette = () => {
  const items = results()
  return items.length
    ? items.map(({ label, icon: name, key, request }, i) => html`<li role="option" data-run="${i}" aria-selected="${i === state.at}">
        ${request ? mark(request.status) : icon(name)}<span>${label}</span>${key && html`<kbd>${key}</kbd>`}${request && html`<small>${request.votes} votes</small>`}</li>`)
    : html`<li class="empty">Nothing matches “${state.query}”</li>`
}

const COMMON = new Set('with from that this when your have into for the and before after'.split(' '))
const similar = () => {
  const words = state.form.title.toLowerCase().split(/\W+/).filter(word => word.length > 3 && !COMMON.has(word))
  return state.data.requests.filter(({ title }) => words.some(word => title.toLowerCase().includes(word))).slice(0, 2)
}
const similarView = () => {
  const found = similar()
  return found.length > 0 && html`<p>Already on the list</p>${found.map(request => html`<button type="button" data-open-request="${request.id}">
    ${mark(request.status)}<span>${request.title}</span><small>${request.votes} votes</small></button>`)}`
}
const askerView = () => {
  const { name, company, mrr } = person(state.form.customer)
  return html`<b>${name}</b> ${company}, ${money(mrr)}/mo`
}

function openLayer(name) {
  Object.assign(state, { layer: name, query: '', at: 0, menu: false })
  if (name === 'form') state.form = { title: '', details: '', tag: TAGS[0], customer: state.data.customers[0].id }
  layer.innerHTML =
    name === 'palette'
      ? html`<div class="scrim" data-do="dismiss"></div><div class="palette" role="dialog" aria-modal="true" aria-label="Commands">
          <label>${icon('search')}<input aria-label="Command" placeholder="Search or run a command" autocomplete="off" spellcheck="false" /></label>
          <ul role="listbox"></ul></div>`
      : html`<div class="scrim" data-do="dismiss"></div><form class="form" role="dialog" aria-modal="true" aria-label="New request">
          <input class="name" name="title" aria-label="Title" placeholder="What do they want?" maxlength="120" autocomplete="off" required />
          <textarea name="details" aria-label="Details" placeholder="In their words" rows="2" maxlength="2000"></textarea>
          <div class="similar"></div>
          <fieldset><legend>Who asked</legend><div class="pick">${state.data.customers.slice(0, 8).map(({ id, name }, i) => html`
            <label title="${name}"><input type="radio" name="customer" value="${id}" ${i === 0 && html`checked`} />${face(id, name)}</label>`)}</div><p class="asker"></p></fieldset>
          <fieldset><legend>Area</legend><div class="chips">${TAGS.map((tag, i) => html`
            <label><input type="radio" name="tag" value="${tag}" ${i === 0 && html`checked`} /><span data-tag="${tag}">${tag}</span></label>`)}</div></fieldset>
          <footer><button type="button" class="plain" data-do="dismiss">Cancel</button><button class="primary">Add request</button></footer></form>`
  render()
  $('input', layer).focus()
}

function dismiss() {
  state.layer = null
  const [...old] = layer.children
  for (const element of old) element.setAttribute('data-out', '')
  setTimeout(() => old.forEach(element => element.remove()), 160)
}

async function submit() {
  const { title, details, tag, customer } = state.form
  if (!title.trim()) return
  try {
    const request = await api('POST', '/api/requests', { title, details, tag, customer })
    dismiss()
    state.data.requests.unshift(request)
    if (state.route !== '/') history.pushState(null, '', '/')
    set({ route: '/', filter: 'all', fresh: request.id, open: null })
    toast(html`${face(customer)}<p><b>Added to Requests</b>${person(customer).name} will hear when it ships</p>`)
    setTimeout(() => (state.fresh = null), 2000)
  } catch (error) {
    toast(html`<p><b>That didn’t save</b>${error.message}</p>`)
  }
}

// ---- Drawing and input

function go(route) {
  history.pushState(null, '', route)
  set({ route, open: null, menu: false })
}

let shell = false
let shown = null
function render() {
  if (!shell) {
    app.innerHTML = '<aside class="side"></aside><main></main><div class="detail"></div>'
    shell = true
  }
  draw($('.side'), sidebar())
  const main = $('main')
  main.dataset.view = state.route === '/roadmap' ? 'roadmap' : 'requests'
  draw(main, state.route === '/roadmap' ? html`${topbar('Roadmap')}${boardView(state.data.requests, STATUSES, faces)}` : requestsView())
  const panel = $('.detail')
  panel.toggleAttribute('data-still', state.open !== null && state.open === shown) // slides in once per request
  shown = state.open
  draw(panel, detail())
  const list = $('.palette ul')
  if (list) {
    draw(list, html`${palette()}`)
    list.style.height = `${Math.max(1, results().length) * 48 + 14}px`
  }
  const form = $('.form')
  if (form && state.layer === 'form') {
    draw($('.similar', form), html`${similarView()}`)
    draw($('.asker', form), askerView())
  }
}

const DO = {
  palette: () => openLayer('palette'),
  form: () => openLayer('form'),
  dismiss,
  close: () => set({ open: null, menu: false }),
  menu: () => set({ menu: !state.menu, at: Object.keys(STATUSES).indexOf(find(state.open).status) }),
  logout: async () => {
    await api('POST', '/api/logout')
    location.href = '/login'
  },
}

document.addEventListener('click', event => {
  const target = event.target.closest('a, button, li[data-run], .scrim')
  if (!target) return state.menu && set({ menu: false })
  const { do: action, vote: voteFor, openRequest, filter, status, run } = target.dataset
  if (target.matches('a[href^="/"]')) {
    event.preventDefault()
    go(target.getAttribute('href'))
  } else if (action) DO[action]()
  else if (voteFor) change(Number(voteFor), { voted: !find(Number(voteFor)).voted })
  else if (openRequest) {
    if (state.layer) dismiss()
    set({ open: Number(openRequest), menu: false })
  } else if (filter) set({ filter })
  else if (status) pick(status)
  else if (run) choose(Number(run))
})

function pick(status) {
  state.menu = false
  if (find(state.open).status === status) render()
  else change(state.open, { status })
}

function choose(index) {
  const item = results()[index]
  if (!item) return
  dismiss()
  item.run()
}

layer.addEventListener('input', ({ target }) => {
  if (state.layer === 'palette') set({ query: target.value, at: 0 })
  else set({ form: { ...state.form, [target.name]: target.value } })
})
layer.addEventListener('submit', event => {
  event.preventDefault()
  submit()
})

document.addEventListener('keydown', event => {
  const { key } = event
  if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === 'k') {
    event.preventDefault()
    return state.layer === 'palette' ? dismiss() : openLayer('palette')
  }
  if (key === 'Escape') return state.layer ? dismiss() : set(state.menu ? { menu: false } : { open: null })
  const step = { ArrowDown: 1, ArrowUp: -1 }[key]
  const count = state.layer === 'palette' ? results().length : state.menu ? 4 : 0
  if (step && count) {
    event.preventDefault()
    return set({ at: (state.at + step + count) % count })
  }
  if (key === 'Enter' && count) {
    event.preventDefault()
    return state.layer ? choose(state.at) : pick(Object.keys(STATUSES)[state.at])
  }
  if (state.layer || event.metaKey || event.ctrlKey || event.altKey || event.target.matches('input, textarea')) return
  if (key === 'c') {
    event.preventDefault()
    openLayer('form')
  }
  if (key === 's' && state.open) DO.menu()
})

addEventListener('popstate', () => set({ route: location.pathname, open: null, menu: false }))
enableDrag(app, { onMove: (id, status, before) => change(id, { status, before }), onOpen: id => set({ open: id, menu: false }) })

state.data = await api('GET', '/api/data')
render()
document.documentElement.dataset.ready = ''
