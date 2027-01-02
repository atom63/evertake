# UI demo videos: SOP

Scripted screen recordings of a real web UI: Playwright drives the app, a fake cursor shows every move, a
virtual camera pushes in on what changes, and ffmpeg writes an H.264 MP4. Every video is regenerated from
code, so a UI change means re-running one command, not re-recording by hand.

This SOP is project-agnostic. A project keeps only its scenes and a `demo.config.ts`; the recorder, the
rules and the checks live here.

## 0. Set up a project (once)

```bash
npx evertake init      # in the app's folder
npx evertake doctor    # what is still missing, with the fix for each
```

`init` adds `evertake` and `playwright` as dev dependencies with the project's package manager (`--skip-install`
to do that yourself), writes `demo.config.ts`, `demo/scenes.ts`, the agent skill `record-ui-demo` in
`.claude/skills` (Claude Code) and `.agents/skills` (Codex, Gemini CLI), and `.github/workflows/demos.yml`, adds a
`demo` script and `demos/` to `.gitignore`, and downloads Playwright's Chromium. It keeps files that exist
(`--force` to overwrite).

Then:

1. Check `server` in `demo.config.ts`. `init` guesses it from the dependencies: Vite is started in process;
   Next.js, Nuxt, Astro, Angular and other apps with a `dev` or `start` script go through
   `serve(command, url)`, which runs the command and waits for the URL; without a `url` it is the first local address
   the command prints. `serveFolder('.')` serves plain files (an `index.html`, a built app). Or give a URL that is
   already running.
2. Pick a camera movement style (`movement`, see "Camera movement" below), and pass the project's motion token as
   `motion` (`{ ease, seconds }`, section 3, rule 3) if the app has one.
3. If the app's sliders or selects are custom components, set `ui` (see "UI adapter" below).
4. Add the motion check to CI (section 6).

If the app has a login, read "An app with a login and data" below before the first scene.

Needs ffmpeg on PATH; evertake never installs system packages, so `init` and `doctor` print the command for
this OS. If Chromium was not downloaded, the first recording downloads it. Where that can't be downloaded (a cloud
container), a Chromium in `PLAYWRIGHT_BROWSERS_PATH` is used whatever its revision (Claude Code cloud has one), and
`CHROMIUM_PATH` names any other.

### An app with a login and data

Most products open on a sign-in page and an empty account. Neither belongs in the video: sign in and load the data in
`setup`, which is not filmed. `examples/shortlist` in the evertake repository does all of this.

**Signing in.** Each scene records in a new browser context, so it starts signed out. Use a test user, never your own
account, and pick the first way your app allows:

1. **The app has a password login or a test-only login route.** Call it from `setup`. `page.request` shares its cookies
   with the page, so the login page never opens:

   ```ts
   const signedIn = (path: string) => async (page: Director['page'], baseUrl: string) => {
     const login = await page.request.post(new URL('/api/login', baseUrl).href, {
       data: { email: process.env.DEMO_EMAIL, password: process.env.DEMO_PASSWORD },
     })
     if (!login.ok()) throw new Error(`login answered ${login.status()}`)
     await page.goto(new URL(path, baseUrl).href)
     await page.getByRole('navigation').waitFor()   // something only a signed-in page has
   }

   { id: 'roadmap', title: 'Roadmap', setup: signedIn('/roadmap'), async run(d) { /* … */ } }
   ```

   An app whose form posts itself (not JSON) takes `form: { … }` in place of `data`. A wrong password there often answers
   200 with the login page again, so check `login.url()` too.

2. **The login is a form and nothing else** (a framework's server action, say). Fill it in in `setup` with
   `page.getByLabel(…).fill(…)` and wait for the page after it. Slower, but not filmed either.

3. **Google, GitHub, a magic link or a passkey.** Sign in once by hand and save the browser's state:

   ```bash
   npx playwright open --save-storage=demo/auth.json http://localhost:3000   # sign in, then close the window
   echo demo/auth.json >> .gitignore                                         # it holds a live session
   ```

   ```ts
   export default defineConfig({ context: { storageState: 'demo/auth.json' }, /* … */ })
   ```

   Every scene, comparisons included, then starts signed in. The state holds cookies and `localStorage` for the address
   you signed in at, so `server` must use the same host and port each time. It expires with the session: when scenes fail on the
   login page, save it again. In CI, write the file from a secret before the run. Where you can, add a test-only login
   route and use the first way instead: nothing expires.

**Data.** What is on the page is half of the video.

- **Write a seed for the demo**, not lorem ipsum and not a copy of production: ten or so rows, names and numbers a
  customer would recognise, some of each state. Never film real customers' data.
- **Put it back before every scene.** A scene that moves a card changes what the next one finds, and a second run would
  start from the first one's leftovers. Reset in `setup`, through a route or a script that only exists in test
  (`await page.request.post('/api/test/reset')`), or give each scene its own account.
- **Count times back from now** (`now - 2 * HOUR`), so "2h ago" reads the same in every recording. A date that changes
  each day makes the pull request comment report a change that isn't one.
- **Record against a local or test server**, never production: a scene clicks real buttons.

**Check that it worked.** End a beat by checking what the app did, so a broken flow fails the run rather than filming
nothing: `await d.until(() => card.isVisible(), 'the card did not move')`.

## 1. Record

```bash
npx evertake --list                    # scene ids, and the extra styles each has
npx evertake --draft <scene>           # about 10 s: a storyboard and what to fix, to demos/draft/
npx evertake --preview <scene>         # 960 px pass that moves like the final, to demos/preview/, about a minute
npx evertake sheet <video.mp4>         # timestamped contact sheet of any video
npx evertake <scene>                   # final: 1920 px wide, 60 fps, MP4 + JPEG cover
npx evertake                           # every scene, one MP4 each
npx evertake --publish <dir>           # and copy the MP4s and covers there
npx evertake --style spec <scene>      # the optional spec style (section 4)
npx evertake --reel <cmp…>             # comparison scenes (section 5), joined as chapters
npx evertake --style vertical <scene>  # 9:16 cut for Shorts, Reels and TikTok (below)
npx evertake --gif <scene>             # also write <scene>.gif next to each MP4 (README, issues)
npx evertake --look poster <scene>     # another look (below)
npx evertake --click-sound <scene>     # a click sound on every mouse press (below)
```

`--style vertical` records every scene again on a phone-width page (about 430 CSS px in a look, 405 without one) and
encodes 1080×1920; `--style square` does the same at 1440×1440 on a page about 1040 px wide, so its UI is about a third
larger than 16:9 in a feed (X, LinkedIn). They reuse the scene's `run`, so the page must lay
out at phone width; a scene with its own `styles.vertical` uses that instead. `--gif` makes a 720 px,
12 fps GIF with a palette per clip; keep GIF scenes short, since a GIF is many times the size of the MP4.

Every recording is set in a **look**: its ground, window, captions and keycaps, designed together for 16:9, 1:1 and
9:16. `npx evertake looks` lists them:

| Look | For |
| --- | --- |
| `daylight` (default) | any product: sun through a window on a pale wall in your colour, a quiet caption under the page |
| `dusk` | the same page on more colour: an evening sky, deep at the top and bright at the caption |
| `paper` | more shape behind the page: curved sheets of paper in your colour, one over the other |
| `paper-dark` | a dark UI: the same sheets in near black, their edges lit in your colour |
| `graphite` | a dark UI in any colour: dark grey under a soft lamp, the page a screen with a metal edge |
| `backlight` | a dark UI, best in 9:16: light in your colour from behind the top of the page |
| `poster` | a launch post: your colour edge to edge, a huge headline, the window rising from the bottom |
| `keynote` | a feature in a few words: white, the words large and centred above the page |
| `split` | a bold clip in your colour: large words on it, the page across the line to a pale half |
| `laptop` | a product photo: the page on a laptop in a white studio, or on a phone in 9:16 and for a portrait page |
| `blueprint` | a design detail: drafting paper, corner marks, the caption's detail in mono |
| `steps` | a flow: every caption in a list beside the window, bars that fill in real time |
| `chat` | a walkthrough in a friendly voice: each caption arrives as a message beside the window, and the earlier ones stay |
| `chapters` | a longer demo: the captions name the pieces of a progress bar. With more than three, and always in 9:16, only the current one's words show |
| `block` | a video on its own in a feed: a graphite block on light grey, numbered captions, a red mark that crosses a ruler over the whole video |
| `edge` | a video inside a dark page or a device: the page edge to edge on black, one quiet line under it |

Set `look: { name: 'poster', accent: '#5b5bd6' }` in the config or a style, or `--look` and `--accent` for one run.
The accent is your brand colour; every look builds its palette from it (`block` and `edge` keep their greys and give it to the mark and the cursor; `graphite` and `laptop` keep their greys and give it to the caption).
`block` numbers its captions; `look: { name: 'block', number: 3 }` shows that number instead, for the third take or part. A look also sizes the page to fill its window
(about 1400 px wide in 16:9, 1040 in 1:1, 430 in 9:16), so nothing is cropped. When the app's text comes out small,
set a narrower page: `look: { name, accent, page: { square: 800 } }` (`wide`, `square`, `tall`, or one number for every format, or `--page 800`
for one run). Go down to the narrowest width at which the app still lays out well. A style of your own without a `format`
keeps its `viewport` and sits inside the window. One size of type serves all of a video's captions: long ones make it
smaller, and one that still doesn't fit is an error, so cut the words. In a video with no captions the window moves to
the middle.

Your own look goes in the config beside the built-in ones; `src/looks/poster.ts` in the evertake repository is a good
one to start from:

```ts
import { defineConfig, type Look } from 'evertake'

const receipt: Look = { about: '…', accent: '#c2410c', formats: { wide, square, tall }, fonts: ['Geist'], css: () => `…` }
export default defineConfig({ looks: { receipt }, look: 'receipt', /* … */ })
```

A **frame** is the plain choice in place of a look: `frame: 'studio'` (a rounded window on a gradient), `browser`
(with an address bar: `{ style: 'browser', url: 'app.example.com' }`), `bare` (a hairline on a dark ground) or `none`
(the page edge to edge), or `--frame` for one run. The page keeps the style's `viewport`, and captions go in a band
under it (`captions`). Comparison videos then get their plain stage (section 5).

The **cursor** has four settings that combine freely, in `cursor` or by flag:

- `style` (`--cursor`): `arrow` (default), `system`, `dot`, or `touch`, a fingertip that darkens on a press and leaves
  when it rests.
- `size` (`--cursor-size`): `small`, `medium` (default) or `large`, or a number, where 2 is twice `medium`. The pointer,
  its tag and the press scale together. `large` reads better in a small embed or on a phone.
- `name` and `avatar`: a tag beside it, with either or both. The avatar is an image file or a URL.
- `click` (`--click`): `ring` (default), `ripple`, a disc that spreads from the press, `ink`, colour that floods the
  pressed control, or `none`.

`color` paints all of it. `cursorColor` and `cursorLabel` still work, short for `cursor: { color, name }`.

Videos have no audio track unless something plays a sound (next section) or you ask for the click sound: `--click-sound` for one run, or `clickSound: true`
in the config. Every mouse press sounds once (`click`, `type`, `select`, the start of a `drag`, and
`page.mouse.down()`), on the frame where its ring appears. Use your own sound with `clickSound: 'click.wav'` (any
format ffmpeg reads; the path starts at the folder you run evertake in) and set its peak level with
`{ file, volume }`, up to 1 (default 0.5). The silence a recording opens with is cut for you. The built-in click is
computed by evertake, so there is no licence to check. A GIF and the pull request comparisons stay silent.

### Sounds on actions

Something that happens on the page can have its own sound: a card flies off, a part snaps on, a device starts. Ask for it
where it happens, in the page:

```js
window.evertake?.sound('thunk') // window.evertake exists only while evertake films
window.evertake?.sound('rattle', { delay: 0.03 })
```

The sound's first peak lands on the frame that shows the action, and stays on it when the scene changes. For a page you
don't edit, listen from the scene, before the click:

```ts
await button.evaluate(el => el.addEventListener('click', () => (window as any).evertake.sound('thunk'), { once: true }))
await d.click(button)
```

`await d.sound('whoosh')` in a scene plays one at that point of the script, on the next frame. `d.click()` moves the cursor
first, so a `d.sound()` before it is heard before the press.

- Built in, computed by evertake, each with a level of its own:

  | For | Felt: a muffled piano key | Wood: a marimba |
  | --- | --- | --- |
  | a small change: a panel, a tab, a card | `felt` | `wood` |
  | the big change | `felt-big` | `wood-big` |
  | one step of a slider or a list | `felt-step` | `wood-step` |
  | the end of the video | `felt-end` | `wood-end` |

  And effects, for something that really flies, lands or starts: `whoosh`, `thunk`, `metal`, `rattle`, `boot`.

- **Use few, and quiet ones.** Take one set for a video: `felt` unless asked, `wood` for something livelier. Give a sound to
  the three or four changes the demo is about and leave the rest silent: selecting, rows that arrive one by one, what
  comes right before another sound. Leave `volume` out: the built-in levels already match each other and
  can be heard on a phone, and one number for all of them does neither. A second small change can be a little higher: `{ pitch: 1.12 }`.
- Your own, in the config: `sounds: { snap: 'snap.wav', hum: { file: 'hum.mp3', volume: 0.3 } }`. The path starts at the
  folder you run evertake in, the silence a file opens with is cut, and its first ten seconds play.
  `{ thunk: { volume: 0.3 } }` changes a built-in one's level.
- `volume` is the peak level, up to 1 (default: the built-in's own, 0.5 for a file); `delay` is in seconds; `pitch` 1.1 plays it a little higher and
  faster, so that three knocks in a row are not the same knock.
- A name that doesn't exist fails the scene. Sounds on top of each other are turned down where they would clip.
- In TypeScript, declare it once: `declare global { interface Window { evertake?: import('evertake').PageApi } }`.

A scene that throws is skipped, leaves `demos/<scene>.failed.png`, and makes the run exit 1. A scene's
`setup` can `throw new SkipScene('why')` when the build has no such feature; that is not a failure.

## 2. The loop: write, draft, check, record, deliver

1. **Write the scene** (one per feature) in `demo/scenes.ts`, following the rules in section 3.
2. **Draft** it: `--draft <scene>`. The page goes through every frame of the final, but only one in six is filmed, so it
   takes about 10 s and shows what the final will. It prints the beats, writes a storyboard (the picture before and
   after each beat, each tile as wide as a phone) and marks with `!` what it measured to be wrong: a control cut off by the shot, a
   stretch where nothing moves, text too small for a phone (square and vertical), a page too narrow for its content, a
   video over 20 s. `camera stays, full page` means that no closer shot shows all of the target: frame a smaller part, or
   narrow the page. It needs the default `clock: 'frames'`.
3. **Check the storyboard** before any final, and fix everything in one go. Look at a full frame mid-drag too
   (`ffmpeg -ss <t> -i <mp4> -frames:v 1 frame.png`). `--preview` is for watching the motion. Check:
   - the control being changed and the cursor are in shot;
   - the picture visibly changes after each action;
   - nothing waits on a frozen frame;
   - every camera move goes straight from one framing to the next and settles;
   - the video ends on motion, and the first and middle frames of that motion look like two different pictures
     at phone size;
   - the length is 12 to 20 s.
4. **Record the final**: `<scene>`, or no argument for all. Heavy apps take 1 to 3 minutes per scene; run the
   full set in the background.
5. **Deliver** one MP4 per feature, each on its own. Videos are build output: keep them out of git, commit
   only scene and config changes.

## 3. Rules that make a demo read well

1. **Cause, then effect.** Push in (`focus()`) only while typing or picking; pull back (`frame()` on the
   control and the result) before the result re-renders, so the control and what it changed are in
   one shot. While the camera is pushed in, `click`, `type` and `drag` re-aim it if the target is out of shot.
2. **Short first, one video per feature.** 12 to 20 s: a starting state, one input change, one structural
   change, the result in motion. Cut a beat before adding one. No compilations unless asked (`--reel` exists
   for when one is).
3. **One camera move: point to point, one curve, one duration, from one token.** Every zoom and pan goes
   straight from where the camera is to the target, on the movement style's curve and length (default
   ease-in-out, 0.8 s), one move at a time, zoom and pan as one motion. `focus(target, 'close')`, `wide()` and
   `frame(parts)` name a shot and take no zoom, duration or curve. The cursor moves on the same curve. Anything that moves at the
   same time shares one curve and one length; change the feel only in the token, which the app should read too.
4. **Hold briefly after every change** (`hold(600–900)`) so the result reads on a phone. Only `hold()` and
   `animate()` time is kept: any other stretch where the page is busy (the cursor frozen) is cut to 0.12 s,
   and drags and typing are paced as planned however slowly the app renders.
5. **Pick values with a visible change.** Drag the setting that changes the structure of the result, end to
   end, not a 2 % tweak. Check at phone size.
6. **End on motion you can see at a glance.** The last beat plays the result moving (an animation, a loop,
   a transition). The last frame becomes the cover JPEG.
7. **Real product, real content.** Record the actual app in its own theme with its own sample content; no
   mock screens, no CSS zoom on the page.
8. **A caption card per beat, so it reads with the sound off.** One short line that says what the beat shows
   (see "Caption cards" below). The words go out under the project owner's name: they write them or approve
   them; the recorder only places and times them.

### Camera movement

A scene says what to show and how close; the video's movement style has the numbers. `movement` in `demo.config.ts` sets
the style, a scene's own `movement` goes over it, and `--movement` over both.

| Style | Feel | Move | `medium` / `close` / `detail` | Stays at least | Room |
| --- | --- | --- | --- | --- | --- |
| `steady` (default) | even and plain | 0.8 s, strong ease-in-out | 1.44 / 1.73 / 2.07 | 0.4 s | 3% |
| `glide` | slow and soft | 1 s, strong ease-in-out | 1.2 / 1.44 / 1.73 | 0.8 s | 6% |
| `snap` | fast and close | 0.7 s, spring with no overshoot | 1.73 / 2.07 / 2.49 | 0.2 s | 2% |
| `follow` | centres on each thing the cursor goes to | 0.7 s, gentler ease-in-out, faster off the mark | 1.44 / 1.73 / 2.07 | 0.2 s | 3% |
| `still` | no camera moves | | 1 | | |

- **Shots.** `medium`: a control and its result (`frame()`'s default). `close`: one control or panel (`focus()`'s
  default). `detail`: something small, a slider or an icon.
- **Nothing is cut off.** A target too big for its shot gets the next zoom down the ladder (2.49, 2.07, 1.73, 1.44, 1.2)
  that shows all of it, or the full frame. It is measured once, when the move is asked for: for a panel that grows while
  you type, `focus()` the field first and the whole panel after.
- **Presses and keys wait for the camera** to land, in every style.
- **The page and the camera take turns.** A target out of view is scrolled in before the camera moves, and a camera move
  waits for a scroll the page does by itself, such as a smooth one after a click. When the page scrolls under a moving
  camera all the same (the scene's own `scrollTo`, a scroll that comes late), evertake says when: put a `hold()` between them.
- **Your own style.** Put a `Movement` in `movements` and name it in `movement`. Build it from the exported tokens
  (`ZOOM`, `MOVE`, `DWELL`, `PAD`, `REAIM`).
- **Your app's curve.** `motion` goes over the style's curve and length; the shots, stays and room stay the style's.
- **A zoom by hand.** `focus(target, 1.5)` and `frame(parts, { pad, max })` still work, unchecked for fit, and
  `verifyMotion` flags them. If a video needs its own numbers, give them a name in `movements`.

### Annotations

`d.annotate(target, text, { edge?, at? })` points at a piece of UI: a dot on the target, a straight line out
from it, and the words in a dark bubble at the end. Use it instead of caption cards when the words are about one
thing on screen: a note next to the toast reads as part of the demo, a band under the video reads as subtitles.

- **Where the dot goes.** The middle of the target's `edge` (`top` by default), or `at`, page pixels from the
  box's top left. The bubble goes on that side, or the other side when it doesn't fit; it is slid inside the
  current shot and kept clear of the target, and the line always stays on the dot. When nothing fits, it is an
  error: pick another edge or a wider shot. It only keeps clear of its own target, so leave room in the stage
  for a bubble that points away from other UI.
- **Alignment.** Drawn in the page, so the camera zooms the note with the pixels it points at. The dot and line
  are SVG, so they are not snapped to whole CSS pixels and stay on the anchor at any zoom.
- **Size.** Counter-scaled by the shot's zoom: the same size in every shot. So `annotate()` waits for the
  camera to land first (that wait is kept in the video).
- **Timing.** A new `annotate()` replaces the last one; `annotate()` with no target clears it (do that before
  moving the camera away). The reading time and the `.srt` cover annotations too. Measured once: call
  it when the target has stopped moving.
- **Not in comparisons**: both sides play the same script, so it is an error there.

### Caption cards

`d.caption(title, detail?)` starts a card; it stays until the next `caption()`, `caption()` with no title, or
the end. A comparison's cards are the scene's `captions` (section 5).

- **Where.** The look places them, clear of the window, and sets their type. The rest of this point is for a plain
  `frame`: by default in a **band** under the video, in the stage colour (12 % of the page height, 88 CSS px
  at least), so no UI is covered; the video grows by the band. Its type is sized for a 900 px page and grows
  with a taller one, never smaller. `captions: { place: 'overlay' }` in
  `demo.config.ts` draws them as a lower third over the bottom instead (the `spec` and `vertical` styles' default). The band
  takes the context's colour scheme (dark unless set); `captions.theme` overrides it.
- **Length.** A few words. One that doesn't fit its look, or runs past two lines in a band, is an error, so cut the
  words. A card
  stays up for as long as it takes to read (about 15 characters a second in English, 6 in Chinese, 1.5 s at least): when
  the script moves on sooner, the next beat waits, and the run says by how much. A comparison's cards only get a warning.
- **SRT.** Every captioned video also gets `<scene>.srt`, the same cards as subtitles. Upload it only with a
  video that has no cards drawn in (X takes an .srt on the web composer), or viewers with captions on read
  each line twice. It is also the script for a voiceover later.

## 4. Spec style (optional)

An alternative cut for a feature whose story is "this setting does that": a square frame, one tweak per beat,
each beat named by a caption, pink spec marks (dashed box, hairline guides, a mono label) on the
control that changes. A scene opts in with `styles.spec`; `--style spec` records only scenes that have one.

```ts
styles: {
  async spec(d) {
    d.caption('Rings', 'one word · drawn round and round')   // beat 0: what it is
    await d.hold(900)
    d.caption('More rings', 'rings  6 → 20')                  // title + `param  from → to`
    const rings = d.slider('Rings')
    await d.focus(rings, 'detail')                            // push in on the control
    await d.mark(rings, 'rings  6 → 20')                      // dashed box, guides, label
    await d.drag(rings, [0.85])
    await d.unmark()
    await d.frame(['canvas', { at: 'aside', axis: 'x' }])     // pull back: control + result
    await d.hold(700)
    d.caption('Play', 'phase  0 → 2π')
    await d.click(d.page.getByRole('button', { name: 'Play' }))
    await d.hold(2200)                                        // still end on motion
  },
},
```

Rules on top of section 3: 3 to 4 beats, 12 to 18 s; the caption title says what it does and the detail is
`param  from → to`, the same text as the mark; the last beat is motion. Add more styles in `demo.config.ts` (`styles: { vertical: { viewport,
width } }`), each with its own scripts.

## 5. Comparison videos (before / after)

A second kind of scene for a fix or a design tip: two panels side by side in the project's look, the same input
played on a before and an after version of the UI, with a headline and a label for each panel. Put it in
`scenes` like any other scene; `--list` marks it `[compare, …]`.

```ts
{
  id: 'duplicates',
  title: 'Catch duplicates',
  headline: 'Catch duplicates while they type',
  mode: 'together',                              // default; or 'sequential'
  panel: { width: 680, height: 560 },            // each side's page, CSS px
  before: { setup: open('/?similar=off') },      // label 'Before', a neutral pill
  after: { setup: open('/') },                   // label 'After', a filled pill
  async run(d) {                                 // recorded once on each side
    await d.click(d.page.getByRole('button', { name: 'New request' }))
    await d.type(d.page.getByLabel('Title'), 'Text reminders for clients', 70)
    await d.hold(1200)
  },
}
```

`examples/shortlist/demo/scenes.ts` in the evertake repository has this one, and a `sequential` one with captions.

- **Two versions of the real UI.** Each side's `setup` opens its version: a query flag, a route, or a
  preview URL of the old and new build. Same content on both, so the only difference is the fix.
- **Modes.** `together`: both sides play the input at the same moment, so one input shows two outcomes (a
  tip). `sequential`: before plays while after waits on its first frame, then after plays while before
  holds its last (a fix, "watch it break, then watch it not"); the side that is not playing sits faded
  toward the stage, like a spotlight that moves across. Both end with a second of the two outcomes side by
  side (the cover).
- **Eased throughout.** In a look the video opens and ends on the full picture. On the plain stage the frame fades in
  from the stage colour while the panels rise into place, and fades out at the end. These and the spotlight are one move of the `motion` token (its curve and length), so a
  comparison moves like the camera and the app. Chapters joined with `--reel` cut in a look, and dip through the
  stage colour on the plain stage.
- **Labels.** `label` overrides `Before` / `After`. `verdict: 'bad' | 'good'` turns a label into a verdict
  with a ✕ or ✓ ("Added twice" / "Caught in time"). `code` adds a code card under it;
  lines starting with `+ ` are drawn in the accent colour. `headlineStyle: 'prompt'` sets the headline as a command line.
- **Look.** A comparison takes the project's `look`, accent and cursor like any scene, also in `--style square` and
  `--style vertical`, where the panels stack when that makes them clearly larger. The headline is set as the look's
  caption; with `captions`, or as a `prompt`, it gets a line of its own over the panels. Leave code cards out of a
  vertical cut: they take the panels' room.
- **Plain stage.** With `frame`, or when the scene sets `stage`, the panels sit on a flat stage instead. `stage: { width, height, theme }` in CSS px, default 1280 × 720, `light`; the video is the style's
  width (1920 final, 960 preview) at the stage's aspect ratio. Use 1200 × 900 for a 4:3 cut.
- **Captions.** `captions: { intro, before, after, end }`, each a title or `{ title, detail }`, in the
  look's type (on the plain stage, in a band under it). A card starts with its phase and lasts until the next card given: `intro`
  at the start, `before` when before starts playing, `after` when it has finished, `end` on the two
  outcomes. `before` and `after` follow the spotlight, so they need `mode: 'sequential'`; `run` can't call
  `caption()`, since it plays once on each side.

  ```ts
  captions: {
    before: 'Before: only what they want',
    after: 'After: who asked, and what they pay',
    end: 'Know who you build for',
  },
  ```
- **Several fixes in one video.** One comparison per scene, then join them as chapters:
  `evertake --reel share-sheet sort carousel` writes `reel.mp4` in that order.

Rules on top of section 3: the panel is the component, not the app (size `panel` to the component plus a
margin, so it reads at phone size); one input per comparison, 5 to 10 s per side; no camera moves (the two
panels must show the same framing); the input must make the difference visible in both modes.

## 6. Keep the motion rule in CI

```ts
// scripts/verify-demo-motion.ts
import { verifyMotion } from 'evertake/verify'
import { MOTION } from '../src/motion/tokens'
const failures = verifyMotion({ motion: MOTION.camera, sceneFiles: ['demo/scenes.ts'] })
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
```

It fails on a zoom, padding or duration given to a camera call, on a home-made easing curve in the scene
files, on camera legs that differ in length or overlap, on zoom and pan running out of step, on a token whose
ffmpeg form and function disagree, and on an encoder camera that differs from `cameraAt`. Pass `appBetween`
(the app's own camera interpolation, if it has a camera track) to check the app and the videos move alike.

### Re-record on every pull request

The `atom63/evertake` GitHub Action ([docs/action.md](https://github.com/atom63/evertake/blob/main/docs/action.md)) records the scenes on the pull request's branch
and on its base, and comments with each changed scene before and after. It runs these steps, which also work by
hand:

```bash
npx evertake --preview --manifest head.json --out demos/head       # on the branch
npx evertake --preview --manifest base.json --out demos/base       # on the base checkout
npx evertake pr --head head.json --base base.json --out demos/pr   # comparisons, GIFs, comment.md, summary.json
```

A scene is unchanged when no 16 px block of its two videos (at 960 px wide, 6 fps) differs by more than 20 of 255
levels and their lengths are within 0.3 s. That catches one recoloured button. A fainter change, such as a corner
radius or a font weight, can fall below what compression alone does, and then counts as unchanged. A scene that fails on the branch is reported with its error and screenshot, and fails the check.

## 7. Director API

| Call | What it does |
| --- | --- |
| `click(locator, { ax, ay, dwell })` | Moves the cursor in an arc, wheel-scrolls the target into view if needed, clicks. A target in view on a page that doesn't scroll is never wheeled, so a canvas or a map stays put. |
| `type(locator, text, delay)` | Clicks the field, selects all, types one character at a time (CJK works). `{ delay, click: false }` types without the cursor, into a field a shortcut just opened. |
| `drag(slider, stops, { msPerStop, pause })` | Drags a slider thumb through positions 0..1 along its track. |
| `dragTo(source, target, { grab, ax, ay, ms, pause })` | Picks up an element and drops it on another, or on a viewport point: cards, sortable rows, canvas nodes, a shape drawn on a canvas, a rotary dial. Native drag and drop and pointer-event drags both work. `grab: { ax, ay }` is where it takes hold, `ax`, `ay` where it lets go (0..1, default the middle). |
| `dropFiles(target, files, { ax, ay, ms, pause })` | Files slide in from the side of the shot to the cursor, which carries them to the target and drops them. The page gets the real files. Paths start at the folder you run evertake in. |
| `key(combo, { show })` | Presses `Enter`, `Meta+K`, `Ctrl+Shift+P`, … and shows it as keycaps. `show` puts other keys on the caps, `false` none. See "Shortcuts" below. |
| `select(select, value)` | Opens a select and clicks the option with that value: a native `<select>` by its locator, or a custom one by its trigger or the trigger's id. The browser's own list can't be filmed, so evertake draws one in its place. |
| `slider(name)` | The slider with that accessible name. `track(slider)` is its track (for `mark`). |
| `hover(locator)` / `press()` / `moveTo(x, y, ms)` | The parts of a click, and a bare cursor move. |
| `path(t => ({ x, y, down }), seconds)` | The cursor along a path of your own, one point a frame, in viewport pixels: to hold something the page animates, on the same curve. `t` runs from 0 to 1, `down` presses or lets go. See "On a path" below. |
| `reveal(locator)` | Wheel-scrolls until the target is in view, easing in and out a little each frame, once the camera has landed. `click`, `type` and `drag` do this, and `focus` and `frame` do when the target is out of view. |
| `hold(ms)` | An intentional pause, kept at full length in the video. |
| `animate(run)` | Films an animation the app plays: `run` plays it and returns how many seconds it should last; the stretch is retimed to that, so slow renders still play at true speed. |
| `focus(locator, selector or {x, y}, shot)` | Camera move to a target: `medium`, `close` (default) or `detail`, wider when the target is too big for it. See "Camera movement". |
| `frame(parts, shot)` | Camera move that fits the union of some regions, measured live, no closer than `shot` (default `medium`). It waits for a part to show; with none, the scene fails. A part is a selector, or `{ at, axis: 'x' or 'y' }` to count on one axis only (a full-height panel). |
| `wide()` | Camera back to the full frame. |
| `annotate(target?, text?, { edge?, at? })` | A dot on the target, a straight line and a bubble with the words; sized for the shot, waits for the camera. Replaces the last one; no target clears it. Not in comparisons. |
| `caption(title?, detail?)` | Caption card from now until the next one; no title ends it. The look sets it. Rendered by the browser, so any script works. Keep it to a few words. |
| `mark(locator, label, { guides })` / `unmark()` | Spec marks on a control, and fading them out. |

### A canvas

A whiteboard, a map or a chart has no elements to point at, so give points in page pixels (`d.viewport` has the page's size):

```ts
const board = d.page.locator('canvas')
// Draw: from a place on the canvas (fractions of it) to a point.
await d.dragTo(board, { x: 600, y: 400 }, { grab: { ax: 0.3, ay: 0.3 } })
// Click a shape.
await d.moveTo(520, 360)
await d.press()
// Drag out and back.
await d.page.mouse.down()
for (const y of [200, 500, 360]) await d.moveTo(520, y, 800)
await d.page.mouse.up()
// Show a region: its middle, in a shot wide enough for it.
await d.focus({ x: 640, y: 400 }, 'medium')
```

An app that names keys by platform in its own hints reads `navigator.platform`; set it in `setup`, with
`page.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }))`, to match ⌘ keycaps.

### Shortcuts

`d.key('Meta+K')` shows the caps, presses them as the page gets the keys and leaves them up for a second; the next
`key()` replaces them, and the same key again presses the same caps. They sit at the bottom of the picture in screen
space, so the camera doesn't zoom them and a modal can't cover them.

- **Names.** Playwright's (`Enter`, `ArrowDown`, `Meta`, `Control`, `Alt`, `Shift`), plus `Cmd`, `Ctrl`, `Option`,
  `Esc`. A combination with ⌘ shows a Mac's symbols (⌘ ⇧ P), any other shows words (Ctrl Shift P).
- **An app that checks the platform.** `Mod+K` presses ⌘ on a Mac and Ctrl elsewhere. To record on Linux and show a
  Mac's keys: `d.key('Mod+K', { show: 'Meta+K' })`.
- **A modifier held through several presses.** Hold it yourself and name it on the caps:
  `await d.page.keyboard.down('Meta')`, then `await d.key('ArrowDown', { show: 'Meta+ArrowDown' })` for each press, then
  `await d.page.keyboard.up('Meta')`.
- **Browser and system shortcuts** (a new tab, the app switcher) do nothing: only the page gets the keys.
- With the click sound on, keys stay silent: it follows mouse presses. `dropFiles` has no press, so it is silent too.

### UI adapter

`drag` and `select` need to find a slider's thumb and track and a select's options. The defaults cover
native controls and headless libraries that tag parts with `data-slot` (Base UI, shadcn). For
anything else, set `ui` in `demo.config.ts`:

```ts
ui: {
  sliderThumb: (slider) => slider,                                   // role=slider is the thumb
  sliderTrack: (slider) => slider.locator('xpath=ancestor::*[contains(@class,"track")][1]'),
  option: (page, value) => page.getByRole('option', { name: value }),
  selectTrigger: (page, id) => page.locator(`#${id}`),
}
```

### On a path

`moveTo` picks its own length and arc. To keep the cursor on something the page animates, say where it is in each frame:

```ts
const from = { x: 300, y: 420 }
await d.moveTo(from.x, from.y)
await d.page.evaluate(() => window.slideRow()) // 40 px down in 0.9 s, on this same curve
await d.path(t => ({ x: from.x, y: from.y + 40 * easeInOut(t), down: t < 1 }), 0.9)
```

`t` is 1 in the last frame, and the function also gets the seconds since the start: `(t, time) => …`. It may be async, to
measure an element; what it measures is the frame before. Without `down` the button stays as it is. The camera doesn't
follow, so frame the whole path first.

## 8. How it works

- **Cursor:** an init script draws a cursor and click ring in the page and moves them on real `mousemove`
  and `mousedown`. Playwright's mouse drives the UI, so what the cursor does is what happened, drags included.
  Its pointers and press effects are tables in `src/cursor.ts`.
- **On top:** the cursor, annotations and spec marks sit in the browser's top layer and go back above each modal
  `<dialog>`, popover or fullscreen element that opens, so none of them covers the cursor.
- **Things in hand:** a native drag's picture is drawn by the operating system, not the page, so no screenshot holds
  it. An init script draws it instead: a copy of the dragged element (or what the page gave `setDragImage`) under the
  cursor. It works for `page.mouse` too. A drag inside an `<iframe>` shows without it.
- **Cursor in shot:** the cursor never leaves the picture. A move to a point out of shot re-aims the camera, and while
  the camera moves the cursor is held at the edge of the shot until its target comes into view. A cursor at rest goes
  along with the camera, and the arc of a move stays inside the shot. The encode warns if a scene that drives
  `page.mouse` itself loses it.
- **Frame by frame (default, `clock: 'frames'`):** while filming, the page's clock stands still. An init script
  takes over `Date`, `performance.now()`, timers and animation frames, and CDP freezes the document timeline. For
  each frame the director moves the clock on 1 / fps (timers fire in order, every running CSS transition and Web
  Animation moves on by the same amount, animation-frame callbacks run) and takes one screenshot, so every frame
  of the video is its own moment however long the screenshot takes, and a script films the same frames each run.
  The cursor is placed at sub-pixel positions. A page at rest (nothing falls due, runs or changes) is not filmed again,
  so a pause costs almost nothing. The scene starts with the page's transitions finished. While a
  scene waits on the page in `run`, time stands still: a wait on something a timer or animation brings (a menu
  that fades in) must film while it waits, with `await d.until(() => locator.isVisible(), 'menu never opened')`.
  Director calls do this for you. `page.waitForTimeout()` films nothing and moves no time: use `hold()`.
- **From page to page:** a link or a form that loads another page needs nothing special. The new page's clock stands
  still from its first moment, and a screenshot the change of page swallowed is taken again.
- **Frames in the page:** an `<iframe>` of the page's own origin moves with its clock, at any depth. One of another origin
  can't be reached: its timers run in real time, its animations may stand still, and a click
  in it can land beside its target or show a frame late. The cursor is the outer page's in both.
- **View transitions:** `document.startViewTransition()` needs `viewTransitions: true` in the config; without it a scene
  that starts one fails. Chromium stops drawing when one runs in the browser evertake films fastest with, so this takes
  another, in which each screenshot waits for the screen's rate. While the page changes, the last picture stays; a
  change that takes over four seconds is cut by Chromium. Without
  the option, transitions during `setup`, and those between two pages (`@view-transition`), are skipped: the page just
  changes.
- **Slow motion (`clock: 'slowmo'`):** the engine before frame stepping. The page plays `slowmo` times slower than
  real time (default 4) and frames are captured back to back, then re-timed. Keep it for pages the stepped clock
  can't drive (one that animates on a worker or waits on real time in the page).
- **Videos:** a `<video>` on the page keeps the page's time too: each frame, the ones that play are moved on by seeking,
  and the frame waits for their picture. A looping one starts from its beginning. A seek
  decodes everything since the last keyframe, so the page gets a lossless copy of most videos in which every picture is
  one: the same pixels, several times faster. Making it takes about a second for 8 s at 720p. The original plays with
  `gpu: true`, as the two can then differ in colour, for a video over 64 MB or about a minute at 720p, and for unusual
  kinds (10 bits, transparent, turned, HEVC, an uneven frame rate). It is slow far from a keyframe: shorten it, or encode
  it with more keyframes (ffmpeg `-g 15`). Its server has to answer range requests, as Vite and `serveFolder()` do; where
  it doesn't, a warning names the video and it plays in real time. So does a live stream. The page's own sound is not
  recorded.
- **WebGL and canvas:** drawn in animation frames, they are filmed frame by frame like the rest. The GPU is
  off, so that every run films the same frames, and a heavy 3D scene can take seconds a frame. On a machine with a GPU,
  set `gpu: true` in the config for such a page. Without one, `pixelRatio: 1` draws a canvas that
  follows the pixel ratio with a quarter of the pixels, a little softer; text stays sharp.
  The page sets the canvas's size, so a push-in enlarges it, while text is drawn again at the closer scale. A page that
  lowers its own quality when its frames are slow may do so during `setup`, which runs in real time, and stay there:
  turn that off for the recording, or have `setup` put the quality back before it returns.
- **Frames:** CDP screenshots, each rendered at the scale its shot needs: the output width over the viewport, times the
  camera's zoom, so a push-in is re-rendered, not upscaled. A screenshot takes as long as it has pixels, so while the
  camera rests only the shot is rendered, at its size in the video; while it moves the whole page is (3x at most), and
  the encode cuts the shot out of it. A frame identical to the last is dropped. On the slowed clock every frame is the
  whole page, and one slower than about 90 ms lowers the next one's scale, so motion keeps its frame rate. The CDP screencast and Playwright `recordVideo` are avoided: both
  give CSS-pixel frames however high the device scale factor (and `recordVideo` is a soft ~1 Mbps VP8).
- **Time:** frames keep their real timing, except stalls outside `hold()` and `animate()`, which are squeezed
  to `maxStall`. ffmpeg's concat demuxer turns the variable timing into a constant frame rate.
- **Camera:** `focus`, `frame` and `wide` queue point-to-point moves; `cameraLegs` lays them out in video time,
  each `motion.seconds` long and starting no earlier than the last one landed plus the style's stay. Within a leg, `shotBetween`
  scales the shot about the one point the start and end shots share on screen, with one eased value (zoom in log
  space), so the target travels in step with the zoom. ffmpeg's `perspective` filter cuts each frame through
  that shot with sub-pixel corners (`zoompan` rounds position and size to whole pixels separately, which makes
  zoom and pan shimmer), then Lanczos scales it down. The page never zooms, so hit-testing is exact.
- **Look:** `src/look.ts` lays the look's HTML and CSS out at the video's size. The ground is one still
  (`look-stage.png`). The captions' box is drawn again for each frame in which it changes, with the look's CSS
  animations set to that frame's time, and laid over the video by ffmpeg. The page itself goes in through a mask, as
  in a frame.
- **Frame:** after the camera and the captions, the content is scaled into the window; the browser draws the
  background and chrome (`frame-stage.png`, the window's inside left transparent) and the window's rounded inside
  (`frame-mask.png`), and ffmpeg uses the mask as the content's alpha and lays it over the stage. The window is
  fitted inside the style's padding (sized for a 960 × 540 stage and scaled by area), so the output size and
  the page's aspect ratio both stay.
- **Click sound:** the page notes each mouse press as it draws the ring, and the director turns it into the video
  time of the first frame that shows it. The sound is cut to its start, its first peak found (not the loudest: a
  recorded release can be louder than the press), and mixed into one track with that peak on the frame's time;
  ffmpeg encodes it to AAC. Comparisons mix their sides' presses on the final timeline; with `together`, a click both
  sides share sounds once.
- **Debug:** `DEMO_DEBUG=1` prints each retimed stretch and where it lands in the video.

## 9. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `! … a font did not load` | The font's host is blocked or down. Serve the file from `node_modules` with `page.route` in `setup`. |
| `Executable doesn't exist` | Set `CHROMIUM_PATH`, or `npx playwright install chromium`. |
| A scene fails with a timeout | Open `demos/<scene>.failed.png`; usually a renamed label or id. |
| A chart, a map or a canvas is soft or drawn at the wrong size | It reads `devicePixelRatio`: 1 in a preview, 2 in a final. Look at a frame of the final. |
| `slider has no box` | The adapter can't find the thumb or track: set `ui.sliderThumb` / `ui.sliderTrack`. |
| The control being changed is out of shot | `focus` on it before the action, or name a wider shot (`medium`). |
| `dragTo` moves but nothing lands | The page wants another drop point: set `ax` / `ay`, or `grab` for a drag handle. A list that waits for a long press needs `hover`, `page.mouse.down()`, `hold`, `moveTo`, `page.mouse.up()`. |
| `the page started a view transition` | Set `viewTransitions: true` in `demo.config.ts`. |
| Video too long | Drop a beat (rule 2), then shorten `hold()`s; stalls are already cut. |
| Animation hard to see | Change a structural setting end to end (rule 5). |
| Spec marks in the wrong place | The element moved without scrolling (a popover opened): `unmark()` before, or mark after. |
| `--reel` fails to join | Its videos must share settings: don't mix `--preview` and final runs, or runs with and without the click sound. |

## Existing tools considered (2026-12)

- **playwright-recast**: Playwright trace to video, with TTS, subtitles and auto-zoom. Its cursor only
  travels between click points, so slider drags don't show. Worth pairing for voiceover.
- **Clipwise**: YAML scenarios to MP4 with zoom and device frames. No drag action.
- **Screen Studio-style apps** (OpenScreen, Recordly): manual recording, not scriptable.
