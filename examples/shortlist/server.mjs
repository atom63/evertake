// Shortlist: a small feedback board, the kind of app evertake is for. No dependencies: Node's HTTP server, sessions in
// a cookie, data in memory. `node server.mjs` runs it on http://localhost:4300 (or PORT).
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { seed, STATUSES, TAGS } from './seed.mjs'

const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url))
const FONT = fileURLToPath(new URL('../../fonts/instrument-sans.woff2', import.meta.url))
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
}

/** The test user. A real app reads this from its environment and only creates the user outside production. */
export const TEST_USER = { email: 'ines@daybook.test', password: 'demo-only' }

const same = (a, b) => {
  const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))]
  return x.length === y.length && timingSafeEqual(x, y)
}

async function body(req) {
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > 100_000) throw Object.assign(new Error('Too long'), { status: 413 })
  }
  try {
    const value = JSON.parse(text || '{}')
    if (value && typeof value === 'object') return value
  } catch {}
  throw Object.assign(new Error('Send a JSON object'), { status: 400 })
}

/** Starts the app; resolves to its URL and how to stop it. `port: 0` picks a free one. */
export async function start({ port = 0 } = {}) {
  let data = seed()
  const sessions = new Set()

  const api = async (req, res, path) => {
    const json = (status, value, headers = {}) =>
      res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(value))
    const session = /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1]

    if (req.method === 'POST' && path === '/api/login') {
      const { email, password } = await body(req)
      if (!same(email, TEST_USER.email) || !same(password, TEST_USER.password))
        return json(401, { error: 'That email and password don’t match.' })
      const id = randomUUID()
      sessions.add(id)
      return json(200, { ok: true }, { 'set-cookie': `session=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800` })
    }
    if (!sessions.has(session)) return json(401, { error: 'Sign in first.' })

    if (req.method === 'POST' && path === '/api/logout') {
      sessions.delete(session)
      return json(200, { ok: true }, { 'set-cookie': 'session=; Path=/; Max-Age=0' })
    }
    // Puts the seed data back, so every recording starts from the same rows. A real app has this in tests only.
    if (req.method === 'POST' && path === '/api/test/reset') {
      data = seed()
      return json(200, { ok: true })
    }
    if (req.method === 'GET' && path === '/api/data') return json(200, data)
    if (req.method === 'POST' && path === '/api/requests') {
      const { title, details = '', tag, customer } = await body(req)
      if (typeof title !== 'string' || !title.trim()) return json(400, { error: 'Give the request a title.' })
      const asker = data.customers.find(({ id }) => id === customer) ?? data.customers[0]
      const request = {
        id: Math.max(...data.requests.map(({ id }) => id)) + 1,
        title: title.trim().slice(0, 120),
        details: String(details).trim().slice(0, 2000),
        tag: TAGS.includes(tag) ? tag : TAGS[0],
        status: 'new',
        votes: 1,
        voted: false,
        mrr: asker.mrr,
        voters: [asker.id],
        at: Date.now(),
      }
      data.requests.unshift(request)
      return json(201, request)
    }
    const id = req.method === 'PATCH' && /^\/api\/requests\/(\d+)$/.exec(path)?.[1]
    if (id) {
      const index = data.requests.findIndex(request => request.id === Number(id))
      if (index < 0) return json(404, { error: 'No such request.' })
      const { status, voted, before } = await body(req)
      const request = data.requests[index]
      if (typeof voted === 'boolean' && voted !== request.voted) {
        request.voted = voted
        request.votes += voted ? 1 : -1
      }
      if (Object.hasOwn(STATUSES, status)) request.status = status
      // `before`: the request it now sits above on the roadmap; null puts it last.
      if (before !== undefined && before !== request.id) {
        data.requests.splice(index, 1)
        const at = data.requests.findIndex(other => other.id === before)
        data.requests.splice(at < 0 ? data.requests.length : at, 0, request)
      }
      return json(200, request)
    }
    return json(404, { error: 'Not found' })
  }

  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    try {
      if (path.startsWith('/api/')) return await api(req, res, path)
      const file =
        path === '/fonts/instrument-sans.woff2'
          ? FONT
          : join(PUBLIC, normalize(extname(path) ? path : path === '/login' ? '/login.html' : '/index.html'))
      if (file !== FONT && !file.startsWith(PUBLIC)) throw Object.assign(new Error('Not found'), { status: 404 })
      const bytes = await readFile(file)
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'font/woff2' }).end(bytes)
    } catch (error) {
      const status = error.status ?? (error.code === 'ENOENT' ? 404 : 500)
      res
        .writeHead(status, { 'content-type': 'application/json' })
        .end(JSON.stringify({ error: status === 500 ? 'Something broke.' : error.message }))
    }
  })
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done))
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () =>
      new Promise(done => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await start({ port: Number(process.env.PORT ?? 4300) })
  console.log(`Shortlist on ${url}\nSign in as ${TEST_USER.email} / ${TEST_USER.password}`)
}
