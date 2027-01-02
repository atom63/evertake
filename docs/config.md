# Config

`demo.config.ts` names your scenes and says how to start your app. It is TypeScript, loaded as it is: no build step.
Only `scenes` and `server` are required.

```ts
import { defineConfig, serve } from 'evertake'
import { scenes } from './demo/scenes'

export default defineConfig({
  scenes,
  server: () => serve('npm run dev', 'http://localhost:3000'),
  look: { name: 'daylight', accent: '#2c7fff' },
  movement: 'steady',
  cursor: { size: 'large', name: 'Mia', click: 'ripple' },
})
```

`evertake init` writes this file for your app, and pins the exact versions of evertake and Playwright it installs, so an
upgrade never changes your videos by surprise.

## Your app

| Field | Default | |
| --- | --- | --- |
| `scenes` | required | One video each: [scenes](https://github.com/atom63/evertake/blob/main/SOP.md#7-director-api) and [before and after comparisons](https://github.com/atom63/evertake/blob/main/SOP.md#5-comparison-videos-before--after). |
| `server` | required | The URL of an app that is running, or an async function that starts it and returns `{ url, close }`; `close` stops it. |
| `context` | dark, `en-US` | Playwright's browser context options: colour scheme, locale, a saved login. |
| `ui` | native controls and `data-slot` parts | Where custom sliders and selects [keep their parts](https://github.com/atom63/evertake/blob/main/SOP.md#ui-adapter). |

Three ways to give a `server`:

```ts
server: 'http://localhost:5173'                                // already running
server: () => serve('npm run dev', 'http://localhost:3000')    // runs the command, waits for the URL
server: () => serveFolder('.')                                 // plain files: an index.html, a built app
```

Without its URL, `serve` takes the first local address the command prints. If something already answers at the URL, `serve`
stops with an error: give the URL alone to record that app. For an app with a login, see
[An app with a login and data](https://github.com/atom63/evertake/blob/main/SOP.md#an-app-with-a-login-and-data).

## Look

| Field | Default | |
| --- | --- | --- |
| `look` | `'daylight'` | A name, or `{ name, accent, page, number }`. |
| `looks` | | Your own looks by name. |
| `frame` | | A plain frame in place of a look: `'studio'`, `'browser'`, `'bare'`, `'none'`, or `{ style, theme, background, url }`. |
| `captions` | `{ place: 'band' }` | With a `frame` only: `place` is `'band'` (under the video) or `'overlay'`, `theme` is `'light'` or `'dark'`. `vertical` and `spec` default to `'overlay'`. A look sets its own. |

The built-in looks:

| Look | For |
| --- | --- |
| `daylight` | any product: sun through a window on a pale wall in your colour, a quiet caption under the page |
| `dusk` | the same page on more colour: an evening sky, deep at the top and bright at the caption |
| `paper` | more shape behind the page: curved sheets of paper in your colour |
| `paper-dark` | a dark UI: the same sheets in near black, their edges lit in your colour |
| `graphite` | a dark UI in any colour: dark grey, the page a screen with a metal edge |
| `backlight` | a dark UI, best in 9:16: light in your colour from behind the top of the page |
| `poster` | a launch post: your colour edge to edge and a huge headline |
| `keynote` | a feature in a few words: large and centred on white, above the page |
| `split` | a bold clip: large words on your colour, the page across the line to a pale half |
| `laptop` | a product photo: the page on a laptop in a white studio, on a phone in 9:16 |
| `blueprint` | a design detail: drafting paper, corner marks, values in mono |
| `steps` | a flow: every caption in a list, with bars that fill in real time |
| `chat` | a walkthrough: the captions arrive as messages beside the page |
| `chapters` | a longer demo: the captions as chapters on a progress bar |
| `block` | a feed: a graphite block, numbered captions, a red mark that crosses a ruler |
| `edge` | a dark page or a device: the page edge to edge on black, one line under it |

- `aura` and `night`, from 0.1.0-beta.6 and older, now give `daylight` and `backlight`.
- `accent` is your brand colour. `block` and `edge` keep their greys and use it for the mark and the cursor.
- `page` is the page's width in CSS pixels, one number or `{ wide, square, tall }`. Narrower makes your app's UI larger.
- `number` is what `block` shows in place of the caption's own number, 0 to 99.

To write your own look, see [SOP.md](https://github.com/atom63/evertake/blob/main/SOP.md#1-record).

## Movement

| Field | Default | |
| --- | --- | --- |
| `movement` | `'steady'` | How the camera moves: `'steady'`, `'glide'`, `'snap'`, `'follow'`, `'still'`, or one of your own. A scene can set its own. |
| `movements` | | Your own [movement styles](https://github.com/atom63/evertake/blob/main/SOP.md#camera-movement) by name. |
| `motion` | the movement's | `{ ease, seconds }`: your app's own curve and length, for the camera and the cursor. `ease` is a curve such as the exported `EASE_IN_OUT`, not a CSS string. |

## Cursor and sound

| Field | Default | |
| --- | --- | --- |
| `cursor` | the look's, or `'arrow'` | A style, or `{ style, size, color, name, avatar, click }`. |
| `cursorLabel`, `cursorColor` | | Short for `cursor: { name }` and `cursor: { color }`. |
| `clickSound` | off | `true`, a sound file, or `{ file, volume }` with a volume up to 1 (default 0.5). |
| `sounds` | | Your own sounds by name, `{ snap: 'snap.wav' }` or `{ snap: { file, volume } }`, for the page and scenes to play. |

In `cursor`, `style` is `'arrow'`, `'system'`, `'dot'` or `'touch'`. `size` is `'small'`, `'medium'`, `'large'` or a
number from 0.5 to 4. `click` is `'ring'`, `'ripple'`, `'ink'` or `'none'`. `name` and `avatar` (an image file or a URL)
put a tag beside the cursor.

A sound plays when the page or a scene asks for it by name: `window.evertake?.sound('thunk')` or `await d.sound('thunk')`. Built
in are two soft sets for transitions, `felt` and `wood` (each also with `-big`, `-step` and `-end`), and the effects `whoosh`,
`thunk`, `metal`, `rattle` and `boot`. See
[sounds on actions](https://github.com/atom63/evertake/blob/main/SOP.md#sounds-on-actions).

## Output and engine

| Field | Default | |
| --- | --- | --- |
| `outDir` | `'demos'` | Where the videos go. |
| `workDir` | `'node_modules/.cache/evertake'` | Where frames go while recording, in a folder for each run. Two runs at once that write the same video need an `--out` each, or the last one's stays. |
| `styles` | `default`, `square`, `vertical`, `spec` | More page sizes: `{ viewport, format, width, reusesRun, … }`. One with a built-in name replaces all of it, so spread `BUILT_IN_STYLES.vertical` to change a field. |
| `fps` | `60` | Frames per second. |
| `clock` | `'frames'` | `'frames'` steps the page's clock one frame at a time. `'slowmo'` plays the page slowly instead, for pages the stepped clock can't drive. `--draft` needs `'frames'`. |
| `slowmo` | `4` | With `clock: 'slowmo'`: how many times slower the page plays. |
| `gpu` | `false` | Draw the page with the GPU: for a heavy WebGL page, which takes seconds a frame without it. Frames can then differ a little from run to run, which `evertake pr` may report as a change. |
| `viewTransitions` | `false` | Film the page's view transitions (`document.startViewTransition()`). Chromium can't draw them the way evertake films fastest, so without this a scene that starts one fails. With it, recording takes longer. |
| `pixelRatio` | `2` | The page's `devicePixelRatio`; previews and drafts use 1. With `1` a heavy WebGL page draws a quarter of the pixels, for a softer canvas. |
| `maxStall` | `0.12` | With `clock: 'slowmo'`: the longest a page stall lasts in the video, in seconds. |
| `sceneFiles` | none | Your scene files, for a script of yours to pass to [`verifyMotion`](https://github.com/atom63/evertake/blob/main/SOP.md#6-keep-the-motion-rule-in-ci). Recording doesn't use it. |
