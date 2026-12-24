// Builds the site into dist/. No dependencies: `node build.mjs`.
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { MEDIA, fetchMedia } from './media.mjs'
import { DESCRIPTION, EXAMPLES, FAQ, GITHUB, HERO, NPM, PARTS, SITE, TITLE } from './src/content.mjs'
import { DIGITS, LAYOUT, armFace, counterFace, dialNumbers, headAt, keyFace, mark, recorder } from './src/recorder.mjs'

const at = path => fileURLToPath(new URL(path, import.meta.url))
const read = path => readFileSync(at(path), 'utf8')
const placeholders = JSON.parse(read('src/placeholders.json'))

/** The page's words as plain text. */
const plain = html =>
  html
    .replaceAll(/(<br>)+/g, ' ')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&#8209;', '-')
/** A headline of two sentences breaks between them. */
const lines = text => text.replaceAll(/([.?]) /g, '$1<br>')
const copyButton = `<span class="cp"><button class="btn" aria-label="copy npx evertake init"><i class="sp"></i><span class="w" aria-hidden="true"><span class="a">npx evertake init</span><span class="b">copied</span></span></button><span class="live vh" aria-live="polite"></span></span>`

/** A clip's video and what shows when it is paused, loading or failed. */
const player = shows =>
  `<video muted loop playsinline preload="none" aria-label="${shows}"></video><button class="pp" aria-label="pause video"><span class="mi"><img src="a/mod-play.webp" alt="" loading="lazy">${keyFace('play')}</span></button><p class="er"><span>this video didn’t load.</span><button>try again</button></p><i class="ld" aria-hidden="true"></i>`

/** One clip, in all its states (see clip.css). The blurred first frame is in the page, so it shows before any request. */
const clip = ({ id, layout, shows }) => {
  const shape = layout.split(' ').at(-1)
  const [w, h] = { wide: [1600, 900], tall: [810, 1440], sq: [1200, 1200] }[shape]
  return `<div class="clip ${shape}" data-id="${id}" style="--ph:url(${placeholders[id]});--phs:url(${placeholders[`${id}-s`]})"><picture><source media="(max-width:600px)" srcset="v/x-${id}-s.jpg"><img src="v/x-${id}.jpg" alt="" width="${w}" height="${h}" loading="lazy" decoding="async"></picture>${player(shows)}</div>`
}

/** The hero's first clip, on the screen of the recorder taken apart. */
const screenClip = `<div class="clip" data-id="screen" data-src="glass-new"><picture><img src="v/glass-new-0.jpg" alt="" width="1152" height="648" loading="lazy" decoding="async"></picture>${player('A line is added to a release board and dragged to shipped')}</div>`

const examples = EXAMPLES.map(e => {
  const picture = e.layout.includes('tall') ? `<div class="ph"><div class="bz">${clip(e)}</div></div>` : clip(e)
  return `<section class="ex ${e.layout}" id="${e.id}"><div class="hd"><h2>${lines(e.headline)}</h2><p class="soft">${e.text}</p></div><div class="fm">${picture}</div></section>`
}).join('\n')

/** The recorder taken apart: blocks start assembled and slide to their place. One unit is 56 px on a 1344 px stage. */
function apart() {
  const unit = 56
  const T = LAYOUT.d.t
  const places = {
    arm: [0, 0],
    screen: [0, 170],
    counter: [756, 170],
    dial: [1134, 170],
    take: [0, 720],
    play: [378, 720],
    compare: [756, 720],
    post: [1134, 720]
  }
  const faces = {
    arm: () => armFace('d', true) + `<i class="head" style="${headAt('d', 0, true)}"></i>`,
    screen: () =>
      '<div class="glass" style="left:3.65%;top:4.2%;width:92.7%;height:78.9%">' +
      screenClip +
      '</div><div class="strip" aria-hidden="true" style="left:3.65%;top:84%;width:92.7%;height:11.5%"><span>evertake</span><span>glass, after</span></div>',
    counter: () => counterFace('001') + '<div class="ct" style="left:16.4%;top:69%;width:60%;height:16%">take</div>',
    dial: () =>
      dialNumbers() + '<div class="knob" style="left:15%;top:15%;width:70%;height:70%;--r:-60deg"><i></i></div>'
  }
  const cq = n => (n / 13.44).toFixed(3)
  const top = T.arm[1] + T.arm[3] / 2
  const parts = Object.entries(places).map(([name, [px, py]]) => {
    const [x, z, w, h] = T[name]
    const [tx, ty, tw] = name === 'arm' ? [w * unit + 42, 8, 300] : [0, h * unit + 14, name === 'screen' ? 520 : 210]
    const from = [235 + (x - w / 2 + 7.8) * unit - px, 60 + (top - z - h / 2) * unit - py]
    const [title, text] = PARTS[name]
    return `<div class="mod m-${name}" style="--w:${cq(w * unit)};--ar:${w}/${h};--x:${cq(px)};--y:${cq(py)};--dx:${cq(from[0])};--dy:${cq(from[1])}"><div class="mi"${name === 'screen' ? '' : ' aria-hidden="true"'}><img src="a/mod-${name}.webp" alt="" loading="lazy">${faces[name]?.() ?? keyFace(name)}</div><p style="--cx:${cq(tx)};--cy:${cq(ty)};--cw:${cq(tw)}"><b>${title}</b><br>${text}</p></div>`
  })
  return `<div class="apart">${parts.join('\n')}</div>`
}

/** What the page is about, for search engines. */
const about = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'evertake',
  description: DESCRIPTION,
  url: `${SITE}/`,
  image: `${SITE}/og.png`,
  applicationCategory: 'DeveloperApplication',
  softwareRequirements: 'Node 20 or later, ffmpeg',
  license: 'https://opensource.org/license/mit',
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  author: { '@type': 'Person', name: 'atom63', url: 'https://atom63.io' },
  sameAs: [GITHUB, NPM]
}
const icons =
  '<link rel="icon" href="favicon.svg" type="image/svg+xml"><link rel="icon" href="favicon-32.png" sizes="32x32" type="image/png"><link rel="apple-touch-icon" href="apple-touch-icon.png"><link rel="manifest" href="site.webmanifest">'
const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#dcdcda">`

const index = `<!DOCTYPE html>
<html lang="en"><head>${head}<title>${TITLE}</title>
<meta name="description" content="${DESCRIPTION}">
<link rel="canonical" href="${SITE}/">
<meta property="og:url" content="${SITE}/"><meta property="og:type" content="website"><meta property="og:site_name" content="evertake"><meta property="og:title" content="${TITLE}"><meta property="og:description" content="${DESCRIPTION}">
<meta property="og:image" content="${SITE}/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="the evertake recorder, next to the words ${HERO.headline.slice(0, -1)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:creator" content="@atom63_">
${icons}
<script type="application/ld+json">${JSON.stringify(about)}</script>
<link rel="preload" href="a/archivo.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" as="image" href="a/body-m.webp" media="(max-width:900px)"><link rel="preload" as="image" href="a/body-d.webp" media="(min-width:901px)"><link rel="preload" as="image" href="v/glass-new-0.jpg" fetchpriority="high">
<link rel="stylesheet" href="sys.css"><link rel="stylesheet" href="page.css">
<noscript><style>.apart .mod{transform:none!important}.apart p{opacity:1!important}.clip .pp,.dev .hit{display:none!important}.dev .glass{background:url(v/glass-new-0.jpg) center/cover!important}</style></noscript>
<script src="app.js" defer></script><script src="ex.js" defer></script></head><body>
<header class="hero" id="top"><nav class="nav" aria-label="page"><a href="#top" class="t20 lg">${mark(28)}evertake</a><a href="#how"><span class="ln">how it works</span><small>ask, script, check</small></a><a href="#examples"><span class="ln">examples</span><small>six apps, six videos</small></a><a href="#faq"><span class="ln">faq</span><small>agents, setup, price</small></a><a href="${GITHUB}"><span class="ln">github</span><small>open source, MIT</small></a></nav>
${recorder('d')}
${recorder('m')}
<div class="copy"><h1>${lines(HERO.headline)}</h1><p class="ld">${HERO.lead}</p><p>${HERO.body}</p><p id="st" class="vh" aria-live="polite"></p>${copyButton}<small>free and open source, on <a href="${GITHUB}"><span class="ln on">github</span></a>.</small></div></header>
<main>
<div id="examples">${examples}</div>
<section id="how"><h2>ask your agent for a demo video.</h2><div class="three">
<div><div class="scr tx"><div class="in"><p class="t20">record adding a line, then dragging it to shipped.</p></div></div><b>ask</b><p class="soft">say it in your own words. evertake init installs a skill your agent follows.</p></div>
<div><div class="scr tx"><div class="in"><pre>d.caption('add what comes next')
await d.type(item, 'keyboard shortcuts')
await d.click(add)
d.caption('drag it over when it ships')
await d.dragTo(card, shipped)</pre></div></div><b>script</b><p class="soft">a few lines of TypeScript, run by Playwright. it stays in your repo, so you can edit it.</p></div>
<div><div class="scr"><div class="in"><img src="a/sheet.jpg" alt="Contact sheet of one take" width="960" height="540" loading="lazy" decoding="async"></div></div><b>check</b><p class="soft">your agent looks through the frames and fixes what’s off before the final recording.</p></div></div></section>
<section><h2>what it does.</h2>${apart()}</section>
<section id="faq"><h2>questions.</h2><div class="qa">${FAQ.map(([q, a], i) => `<details${i ? '' : ' open'}><summary>${q}<i></i></summary><p>${a}</p></details>`).join('')}</div></section>
</main>
<footer><div class="end"><p class="t88">record your first demo.</p>${copyButton}</div><div><span class="t44 lg"><img src="a/icon-dark.webp" width="40" height="40" alt="" loading="lazy">evertake</span><nav aria-label="project"><a href="${GITHUB}"><span class="ln">github</span></a><a href="${NPM}"><span class="ln">npm</span></a><a href="${GITHUB}/issues"><span class="ln">report a bug</span></a><a href="${GITHUB}/blob/main/LICENSE"><span class="ln">MIT license</span></a></nav><nav aria-label="made by"><span>made by <a href="https://atom63.io"><span class="ln on">atom63</span></a></span><a href="https://x.com/atom63_"><span class="ln">@atom63_ on x</span></a></nav></div></footer>
<script type="application/json" id="recorder">${JSON.stringify({ digits: DIGITS, layout: LAYOUT })}</script>
</body></html>
`.replaceAll('<a href="https://', '<a target="_blank" rel="noopener" href="https://') // links to other sites open in a new tab

const notFound = `<!DOCTYPE html>
<html lang="en"><head>${head}<meta name="robots" content="noindex"><base href="/"><title>page not found, evertake</title>${icons}<link rel="stylesheet" href="sys.css">
<style>.nf{min-height:100svh;display:grid;place-content:center;justify-items:center;gap:20px;text-align:center;padding:var(--m)}.nf .mi{position:relative;aspect-ratio:1;width:min(300px,64vw);container-type:inline-size}.nf .mi>img{width:100%;filter:var(--cast)}.nf .mx{position:absolute}.nf a{padding:12px 0}</style></head><body><main class="nf"><div class="mi"><img src="a/mod-counter.webp" alt="">${counterFace('404', 28)}</div><h1>page not found.</h1><a href="./"><span class="ln on">go to the homepage</span></a></main></body></html>
`

const manifest = {
  name: 'evertake',
  short_name: 'evertake',
  description: DESCRIPTION,
  start_url: './',
  display: 'browser',
  background_color: '#dcdcda',
  theme_color: '#dcdcda',
  icons: [192, 512].map(n => ({ src: `icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' }))
}

/** The page for a language model to read: https://llmstxt.org */
const llms = `# evertake

> ${DESCRIPTION}

free and open source, under the MIT license. start with \`npx evertake init\`.

## what it does

${EXAMPLES.map(e => `- ${e.headline} ${plain(e.text)}`).join('\n')}
${Object.values(PARTS)
  .map(([title, text]) => `- ${title}: ${text}`)
  .join('\n')}

## questions

${FAQ.map(([q, a]) => `- ${q} ${a}`).join('\n')}

## links

- [source and docs](${GITHUB})
- [npm](${NPM})
`

const media = await fetchMedia()
cpSync(at('public'), at('dist'), { recursive: true })
mkdirSync(at('dist/v'), { recursive: true })
for (const name of media) copyFileSync(MEDIA + name, at(`dist/v/${name}`))
for (const name of ['app.js', 'ex.js', 'sys.css']) copyFileSync(at(`src/${name}`), at(`dist/${name}`))
// The README's pictures. npm shows the README too, and loads them from here.
cpSync(at('../.github/readme'), at('dist/readme'), { recursive: true })
const write = (name, text) => writeFileSync(at(`dist/${name}`), text)
write('page.css', read('src/page.css') + read('src/clip.css'))
write('index.html', index)
write('404.html', notFound)
write('site.webmanifest', JSON.stringify(manifest, null, 2))
write('llms.txt', llms)
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`)
write(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE}/</loc></url></urlset>\n`
)
console.log(`built dist/ (${media.length} media files)`)
