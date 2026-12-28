// A page's videos and its WebGL keep the page's time: every frame of the test clip carries its number as black and white
// blocks, which are read back from the frames filmed. Part of e2e.mjs; alone:
// `node -e "import('./scripts/e2e-videos.mjs').then(m => m.checkVideos())"`.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Director } from '../dist/director.js'
import { serveFolder } from '../dist/serve.js'
import { launchChromium } from '../dist/setup.js'

const CLIP = 60 // frames, at 30 a second
const FPS = 60
/** The rows of the page, 40 px each: which frame of the clip each shows `t` seconds in; the file may say it is `length` frames long. */
const ROWS = {
  'autoplay, looping': (t, length) => (t * 30) % length,
  'a WebGL texture of a video outside the page, at twice the speed': (t, length) => (t * 60) % length,
  'a texture of one that played before filming began': (t, length) => (t * 30) % length,
  'a texture of one that is only ever sought': t => Math.min(t * 15, CLIP - 1),
  'paused and sought by the page': t => Math.min(t * 15, CLIP - 1),
  'played once': t => Math.min(t * 30, CLIP - 1),
}

const PAGE = `<!doctype html><style>body{margin:0;background:#000}video,canvas{display:block;width:320px}video{height:40px}</style>
<video src="clip.webm" muted loop autoplay playsinline></video>
<canvas width="320" height="120"></canvas>
<video src="clip.webm" muted preload="auto" id="sought"></video>
<video src="clip.webm" muted preload="auto" id="once"></video>
<script>
window.seen = []
for (const type of ['play', 'playing', 'waiting', 'seeking', 'seeked', 'pause', 'ended', 'ratechange'])
  once.addEventListener(type, () => seen.push(type))
const gl = document.querySelector('canvas').getContext('webgl')
if (!gl) throw new Error('no WebGL')
const shader = (type, source) => {
  const it = gl.createShader(type)
  gl.shaderSource(it, source)
  gl.compileShader(it)
  gl.attachShader(program, it)
}
const program = gl.createProgram()
shader(gl.VERTEX_SHADER, 'attribute vec2 at; varying vec2 uv; void main() { uv = vec2(at.x, -at.y) * .5 + .5; gl_Position = vec4(at, 0, 1); }')
shader(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 uv; uniform sampler2D map; void main() { gl_FragColor = texture2D(map, uv); }')
gl.linkProgram(program)
gl.useProgram(program)
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
gl.enableVertexAttribArray(0)
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
const textures = [0, 1, 2].map(() => {
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  return texture
})
// As three.js does it: the texture is taken when the video says it has a new picture, and drawn in the next frame.
window.map = Object.assign(document.createElement('video'), { src: 'clip.webm', muted: true, loop: true })
const outside = props => Object.assign(document.createElement('video'), { src: 'clip.webm', muted: true, preload: 'auto', ...props })
const early = outside({ loop: true })
early.play()
const scrubbed = outside()
let fresh = false
const show = (row, video) => {
  gl.viewport(0, 80 - row * 40, 320, 40)
  gl.bindTexture(gl.TEXTURE_2D, textures[row])
  if (video) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
}
const taken = () => { fresh = true; map.requestVideoFrameCallback(taken) }
window.go = () => {
  const began = performance.now()
  map.playbackRate = 2
  map.requestVideoFrameCallback(taken)
  map.play()
  once.play()
  const draw = now => {
    show(0, fresh && map)
    fresh = false
    show(1, early)
    show(2, scrubbed)
    scrubbed.currentTime = sought.currentTime = Math.min((now - began) / 2000 + .001, 1.98)
    requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
}
</script>`

export async function checkVideos() {
  const dir = mkdtempSync(join(tmpdir(), 'evertake-videos-'))
  const blocks = "color=black:size=320x40:rate=30:duration=2,format=gray,geq=lum='if(mod(floor(N/pow(2,floor(X/40))),2),235,16)'"
  const clip = join(dir, 'clip.webm')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', blocks, '-pix_fmt', 'yuv420p', '-c:v', 'libvpx-vp9', '-b:v', '300k', clip])
  writeFileSync(join(dir, 'index.html'), PAGE)
  const server = await serveFolder(dir)
  // It ignores range requests, as some small dev servers do.
  const plain = createServer((request, response) => {
    if (request.url === '/') response.writeHead(200, { 'content-type': 'text/html' }).end('<video src="clip.webm" muted loop autoplay></video>')
    else response.writeHead(200, { 'content-type': 'video/webm' }).end(execFileSync('cat', [clip]))
  })
  await new Promise(done => plain.listen(0, '127.0.0.1', done))
  const browser = await launchChromium(false)
  const failures = []
  const { warn } = console
  try {
    const served = new Set()
    const film = async (url, seconds, before, clock) => {
      const tab = await browser.newPage({ viewport: { width: 320, height: 240 } })
      tab.on('pageerror', error => failures.push(String(error)))
      // Without the copies, as for `clock: 'slowmo'`, when asked.
      await Director.prepare(tab, undefined, undefined, clock)
      tab.on('response', async response => {
        const { 'content-range': range = '' } = await response.allHeaders()
        // A copy is larger than its original.
        const file = join(dir, new URL(response.url()).pathname)
        if (/copies/.test(url) && range && Number(range.split('/')[1]) !== statSync(file).size) served.add(file)
      })
      await tab.goto(url)
      const d = new Director(tab, join(dir, 'frames'), { fps: FPS, captions: false, capture: { width: 320, maxScale: 1 } })
      await d.start()
      await before?.(tab)
      await d.hold(seconds * 1000)
      await d.stop()
      return { tab, frames: d.frames }
    }

    const { tab, frames } = await film(server.url, 4.5, tab => tab.evaluate(() => window.go()))
    const length = 30 * (await tab.evaluate(() => map.duration))
    if (frames.length < 4.5 * FPS) failures.push(`only ${frames.length} different frames in 4.5 s`)
    const gray = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-framerate', String(FPS), '-i', join(dirname(frames[0].file), '%05d.jpg'), '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
      { maxBuffer: 1 << 28 }
    )
    Object.entries(ROWS).forEach(([name, want], row) => {
      let worst = { off: 0 }
      frames.forEach(({ time }, i) => {
        const t = time - frames[0].time
        // The first pictures of the texture and the seek the page makes come with its first animation frame.
        if (t < 2 / FPS) return
        let shown = 0
        for (let bit = 0; bit < 8; bit += 1)
          if (gray[(i * 240 + row * 40 + 20) * 320 + bit * 40 + 20] > 128) shown += 1 << bit
        const off = Math.abs(shown - want(t, length))
        const round = Math.min(off, CLIP - off)
        if (round > worst.off) worst = { off: round, shown, t }
      })
      // The clip has half as many frames a second as the film, and one that reads its time in a frame draws it in that one.
      if (worst.off > 1.01) failures.push(`${name}: shows frame ${worst.shown} at ${worst.t.toFixed(3)} s, ${worst.off.toFixed(1)} off`)
    })
    const page = await tab.evaluate(() => ({ seen: window.seen.join(' '), ended: once.ended, rate: map.playbackRate }))
    if (page.seen !== 'play playing pause ended') failures.push(`the video played once told the page "${page.seen}"`)
    if (!page.ended || page.rate !== 2) failures.push(`the page reads ended ${page.ended}, speed ${page.rate}`)

    const said = []
    console.warn = text => said.push(text)
    const { frames: moving } = await film(`http://127.0.0.1:${plain.address().port}/`, 0.5)
    if (said.filter(text => /real time.*clip\.webm/.test(text)).length !== 1) failures.push(`a video that can't seek: warned ${JSON.stringify(said)}`)
    if (moving.length < 3) failures.push("a video that can't seek stands still")

    // The page gets a copy of a video that is slow to seek in, and shows the same pixels as with the original. These
    // name no colours: Chromium then guesses by the codec and the size.
    const kinds = { 'vp9.webm': ['libvpx-vp9', '-cpu-used', '8'], 'vp8.webm': ['libvpx', '-cpu-used', '8'], 'h264.mp4': ['libx264'] }
    for (const [name, codec] of Object.entries(kinds))
      execFileSync('ffmpeg', [
        ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=1.5', '-pix_fmt', 'yuv420p'],
        ...['-c:v', ...codec, '-b:v', '3M', join(dir, name)],
      ])
    const tags = Object.keys(kinds).map(name => `<video src="${name}" width="320" height="80" style="display:block" muted loop autoplay></video>`)
    writeFileSync(join(dir, 'copies.html'), `<!doctype html><body style="margin:0">${tags.join('')}`)
    const pictures = []
    for (const clock of ['slowmo', 'frames']) {
      const { frames } = await film(`${server.url}copies.html`, 0.4, undefined, clock)
      pictures.push(frames.map(({ file }) => readFileSync(file, 'base64')).join())
    }
    if (served.size !== 3) failures.push(`${served.size} of 3 videos were copied`)
    if (pictures[0] !== pictures[1]) failures.push('a copied video looks different from the original')

    // A video whose file never comes in full, and that the page gives up, holds no frame up for good.
    const half = createServer((request, response) => {
      if (request.url === '/') return response.writeHead(200, { 'content-type': 'text/html' }).end('<p>')
      const { size } = statSync(clip)
      response.writeHead(206, { 'content-type': 'video/mp4', 'content-length': size, 'content-range': `bytes 0-${size - 1}/${size}` })
      response.write(readFileSync(clip).subarray(0, 1000))
    })
    await new Promise(done => half.listen(0, '127.0.0.1', done))
    const giveUp = async tab => {
      await tab.evaluate(() => (document.body.innerHTML = '<video src="half.mp4" muted autoplay></video>'))
      await tab.waitForTimeout(300)
      await tab.evaluate(() => (document.body.innerHTML = ''))
    }
    const given = film(`http://127.0.0.1:${half.address().port}/`, 0.2, giveUp).then(() => true)
    if (!(await Promise.race([given, new Promise(done => setTimeout(done, 30_000).unref())]))) failures.push('a video that never comes holds the film up')
    half.closeAllConnections()
    half.close()
  } finally {
    console.warn = warn
    await browser.close()
    await server.close()
    plain.close()
    rmSync(dir, { recursive: true, force: true })
  }
  if (failures.length) throw new Error(`videos are off the page's clock\n${failures.join('\n')}`)
  console.log('videos and WebGL on the page clock: ok')
}
