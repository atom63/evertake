// Records the site's videos with this repository's evertake and encodes them for the page, into ../.media/.
//
//   pnpm -C ../.. install && pnpm -C ../.. build     once
//   node record.mjs                                   all of them
//   node record.mjs poster csv                        some
//   node record.mjs --preview poster                  a quick look, in demos/, nothing encoded
//
// Then: node ../media.mjs add && GITHUB_TOKEN=… node ../media.mjs push
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const MEDIA = fileURLToPath(new URL('../.media/', import.meta.url))
const PLACEHOLDERS = new URL('../src/placeholders.json', import.meta.url)

// scene, evertake's flags, and what to write: [name, width in px]. `-s` is the cut for narrow screens.
const EXAMPLES = {
  poster: [
    ['poster', ['--look', 'edge'], [['x-poster', 1600]]],
    ['poster', ['--look', 'edge', '--style', 'square'], [['x-poster-s', 900]]]
  ],
  scoop: [
    [
      'scoop',
      ['--look', 'edge', '--style', 'vertical', '--cursor', 'touch'],
      [
        ['x-scoop', 810],
        ['x-scoop-s', 720]
      ]
    ]
  ],
  duplicates: [
    ['duplicates', ['--look', 'poster', '--accent', '#ff7a2f'], [['x-duplicates', 1600]]],
    ['duplicates-square', ['--look', 'poster', '--accent', '#ff7a2f', '--style', 'square'], [['x-duplicates-s', 900]]]
  ],
  keys: [
    [
      'keys',
      ['--look', 'backlight', '--accent', '#3dffa0', '--style', 'square'],
      [
        ['x-keys', 1200],
        ['x-keys-s', 900]
      ]
    ]
  ],
  csv: [
    ['csv', ['--look', 'edge'], [['x-csv', 1600]]],
    ['csv', ['--look', 'edge', '--style', 'square'], [['x-csv-s', 900]]]
  ],
  ticket: [
    ['ticket', ['--look', 'block'], [['x-ticket', 1600]]],
    ['ticket', ['--look', 'block', '--style', 'square'], [['x-ticket-s', 900]]]
  ]
}
// The five looks on the recorder's dial, in its order.
const LOOKS = { edge: '#ff3d2f', block: '#d32a25', poster: '#cfcfcc', steps: '#2b2b2c', backlight: '#d32a25' }
const SCREENS = Object.entries(LOOKS).flatMap(([look, accent]) =>
  ['new', 'old'].map(v => [`release-${v}`, ['--look', look, '--accent', accent], [[`${look}-${v}`, 1152]]])
)
const CLIPS = { ...EXAMPLES, recorder: SCREENS }

const args = process.argv.slice(2)
const preview = args.includes('--preview')
const wanted = args.filter(a => !a.startsWith('--'))
for (const name of wanted)
  if (!CLIPS[name]) throw new Error(`no clip called ${name}: use ${Object.keys(CLIPS).join(', ')}`)
const ffmpeg = (...more) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...more], { maxBuffer: 1 << 26 })

function encode(video, name, width) {
  const screen = !name.startsWith('x-')
  // The recorder's screen is scrubbed by hand: a key frame every half second makes any moment quick to reach.
  const size = `scale=${width}:-2:flags=lanczos${screen ? ',fps=30' : ''}`
  const seek = screen ? ['-g', '15'] : []
  const out = join(MEDIA, name)
  ffmpeg(
    '-i',
    video,
    '-an',
    '-vf',
    size,
    '-c:v',
    'libx264',
    '-crf',
    '23',
    '-preset',
    'slow',
    '-pix_fmt',
    'yuv420p',
    ...seek,
    '-movflags',
    '+faststart',
    `${out}.mp4`
  )
  ffmpeg(
    '-i',
    video,
    '-an',
    '-vf',
    size,
    '-c:v',
    'libvpx-vp9',
    '-crf',
    '33',
    '-b:v',
    '0',
    ...seek,
    '-row-mt',
    '1',
    '-cpu-used',
    '4',
    `${out}.webm`
  )
  ffmpeg('-i', video, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '3', screen ? `${out}-0.jpg` : `${out}.jpg`)
  // the still on the block in "what it does", and in the shared-link picture
  if (name === 'edge-new')
    ffmpeg('-ss', '6', '-i', video, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '3', `${out}.jpg`)
  if (screen) return
  const tiny = ffmpeg('-i', `${out}.jpg`, '-vf', 'scale=24:-2', '-q:v', '5', '-f', 'image2pipe', '-c:v', 'mjpeg', '-')
  const all = JSON.parse(readFileSync(PLACEHOLDERS, 'utf8'))
  all[name.slice(2)] = `data:image/jpeg;base64,${tiny.toString('base64')}`
  writeFileSync(PLACEHOLDERS, JSON.stringify(all, null, 2) + '\n')
}

mkdirSync(MEDIA, { recursive: true })
for (const name of wanted.length ? wanted : Object.keys(CLIPS))
  for (const [scene, flags, outputs] of CLIPS[name]) {
    const out = mkdtempSync(join(tmpdir(), 'evertake-site-'))
    const cli = [
      '../../bin/evertake.mjs',
      '--cursor-size',
      'large',
      ...flags,
      '--out',
      out,
      ...(preview ? ['--preview'] : []),
      scene
    ]
    execFileSync(process.execPath, cli, { cwd: HERE, stdio: 'inherit' })
    const video = readdirSync(out, { recursive: true }).find(f => String(f).endsWith('.mp4'))
    if (!video) throw new Error(`${scene} wrote no video in ${out}`)
    if (preview) {
      mkdirSync(join(HERE, 'demos'), { recursive: true })
      copyFileSync(join(out, video), join(HERE, 'demos', `${outputs[0][0]}.mp4`))
    } else for (const [file, width] of outputs) encode(join(out, video), file, width)
  }
