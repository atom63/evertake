// The videos and their stills are not in git: every run of the GitHub Action downloads this repository.
// media.json lists them with their SHA-256. They come from the `site-media` release, or else from the site online.
//
//   node media.mjs          fetch what's missing into .media/ (build.mjs does this too)
//   node media.mjs add      list the files in .media/ in media.json, after encoding new ones
//   node media.mjs push     upload what the release doesn't have yet, and create it if needed (needs GITHUB_TOKEN)
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SITE } from './src/content.mjs'

const REPO = 'atom63/evertake'
const RELEASE = 'site-media'
export const MEDIA = fileURLToPath(new URL('./.media/', import.meta.url))
const LIST = new URL('./media.json', import.meta.url)
const list = () => JSON.parse(readFileSync(LIST, 'utf8'))
const sha = data => createHash('sha256').update(data).digest('hex')
/** Assets carry the start of their hash, so a new cut of a clip never replaces the one an older commit asks for. */
const assetName = (name, hash) => `${hash.slice(0, 10)}-${name}`

const token = process.env.GITHUB_TOKEN
const github = (url, init = {}) =>
  fetch(url, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      ...(token && { authorization: `Bearer ${token}` }),
      ...init.headers
    }
  })

/** The release and its assets, or null if there is none yet. */
async function release() {
  const res = await github(`https://api.github.com/repos/${REPO}/releases/tags/${RELEASE}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`the ${RELEASE} release: ${res.status} ${await res.text()}`)
  const { id } = await res.json()
  const assets = new Map()
  for (let page = 1; ; page++) {
    const more = await (
      await github(`https://api.github.com/repos/${REPO}/releases/${id}/assets?per_page=100&page=${page}`)
    ).json()
    for (const a of more) assets.set(a.name, a.url)
    if (more.length < 100) return { id, assets }
  }
}

/** Downloads what .media/ lacks. Every file is checked against its hash, wherever it comes from. */
export async function fetchMedia() {
  mkdirSync(MEDIA, { recursive: true })
  const files = list()
  const missing = Object.entries(files).filter(
    ([name, hash]) => !existsSync(MEDIA + name) || sha(readFileSync(MEDIA + name)) !== hash
  )
  if (!missing.length) return Object.keys(files)
  // With a token, ask the API: a private repository's assets have no public address.
  const assets = token ? (await release())?.assets : null
  const get = async ([name, hash]) => {
    const asset = assetName(name, hash)
    const sources = [
      assets?.has(asset)
        ? () => github(assets.get(asset), { headers: { accept: 'application/octet-stream' } })
        : () => fetch(`https://github.com/${REPO}/releases/download/${RELEASE}/${asset}`),
      // The site online has every file of its last deployment.
      () => fetch(`${SITE}/v/${name}`)
    ]
    for (const from of sources) {
      const res = await from().catch(() => null)
      if (!res?.ok) continue
      const data = Buffer.from(await res.arrayBuffer())
      if (sha(data) === hash) return writeFileSync(MEDIA + name, data)
    }
    throw new Error(
      `${name} is neither in the ${RELEASE} release nor online. Run \`node media.mjs push\` where the file is.`
    )
  }
  for (let i = 0; i < missing.length; i += 8) await Promise.all(missing.slice(i, i + 8).map(get))
  console.log(`fetched ${missing.length} media files`)
  return Object.keys(files)
}

async function createRelease() {
  const res = await github(`https://api.github.com/repos/${REPO}/releases`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tag_name: RELEASE,
      name: 'Website media',
      body: `The videos and stills of ${SITE}, kept out of git. Not a version of evertake: see site/README.md.`,
      prerelease: true,
      make_latest: 'false'
    })
  })
  if (!res.ok) throw new Error(`creating the ${RELEASE} release: ${res.status} ${await res.text()}`)
  return { id: (await res.json()).id, assets: new Map() }
}

async function push() {
  const { id, assets } = (await release()) ?? (await createRelease())
  for (const [name, hash] of Object.entries(list())) {
    const asset = assetName(name, hash)
    if (assets.has(asset)) continue
    const res = await github(`https://uploads.github.com/repos/${REPO}/releases/${id}/assets?name=${asset}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: readFileSync(MEDIA + name)
    })
    if (!res.ok) throw new Error(`${asset}: ${res.status} ${await res.text()}`)
    console.log(`uploaded ${asset}`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2]
  if (command === 'add') {
    const names = readdirSync(MEDIA)
      .filter(name => /\.(mp4|webm|jpg)$/.test(name))
      .sort()
    writeFileSync(
      LIST,
      JSON.stringify(Object.fromEntries(names.map(n => [n, sha(readFileSync(MEDIA + n))])), null, 2) + '\n'
    )
  } else if (command === 'push') await push()
  else await fetchMedia()
}
