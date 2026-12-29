---
name: record-ui-demo
description: Record or update a scripted UI demo video (fake cursor, camera push-ins, MP4) of this project's web UI with evertake, including before/after comparison videos. Use when asked for a demo, 录屏, screen recording, showcase or before/after (对比) video, or after a recorded feature's UI changes.
---

# Record a UI demo video

The recorder is the `evertake` package. Its SOP, `node_modules/evertake/SOP.md`, has the rules, the Director API and
troubleshooting: read sections 2, 3 and 7 before writing a scene. This project's scenes are in the file
`demo.config.ts` imports (usually `demo/scenes.ts`).

## 1. Set up

`npx evertake doctor` names anything missing and its fix. In `demo.config.ts`, check that `server` starts this app
(`serve('npm run dev')`, `serveFolder('.')` for plain files, or a URL that is already running).

An app with a login: sign in and reset the data in `setup`, which is not filmed (SOP, "An app with a login and data").
Use a test user, never the user's own account or production.

## 2. Plan the video

Decide where it will be seen first (when two rows fit, a phone wins); the format, look and camera follow from that. When the user named a look, movement,
cursor or format, or the config has one, keep it.

| It is for | Record with |
| --- | --- |
| a website, docs, a README | the default 16:9 (`--gif` too for a README) |
| X, LinkedIn | `--style square`, with a narrower page than its 1040 px when the app's text is small: `page: { square: 800 }` in `look` |
| people on phones ("clear on a phone"), Shorts, Reels, TikTok | `--style vertical` when the app has a phone layout: the page is about 430 px wide, so its text is close to real size. Else square, with a narrow `page` and close shots |

| Look (`look: { name, accent }`) | Pick it when |
| --- | --- |
| `daylight` (default) | in doubt; a product page; a form or table people should read |
| `dusk`, `paper` | as `daylight`, when the video should stand out more: a strong colour, or shapes behind the page |
| `poster` | a launch post: a few strong words, a simple picture |
| `keynote` | a feature that a few words sell; captions of two to five words |
| `split` | a bold clip for a feed, with a strong brand colour; short captions |
| `laptop` | the product should look like a real thing on a desk or in a hand; the page is smaller, so not for dense UI |
| `steps` | three or more captioned steps; its window is a third smaller, so not for dense UI |
| `chat` | two or more captions that read like someone explaining; a bit smaller window |
| `chapters` | a longer demo with three or more parts, and the viewer should see how far it is |
| `blueprint` | a design or CSS detail with values (`param  from → to`) in the caption's second line |
| `paper-dark` | a dark UI (set `context: { colorScheme: 'dark' }`; for a light UI, `'light'`) |
| `graphite` | a dark UI whose own colours should stay the only ones |
| `backlight` | a dark UI in vertical, where the light over the page has room |
| `block` | a clip on its own in a feed that should look like a small machine; short captions, numbered |
| `edge` | the video goes inside a dark page or a device mockup, so it brings no frame of its own |

How large the app's text is on a phone, where a video is about 400 px wide: its size in CSS px, times 0.22 in 16:9, 0.34 in
square, 0.44 in square with `page: { square: 800 }`, 0.78 in vertical, times the shot's zoom (1.44 `medium`, 1.73 `close`).
Under 6 can't be read, so settle the format, the page width and the shots with this before you write the scene.

`accent` is the product's own brand colour, read from its CSS. `--frame browser` is a plain window with an address bar.

| Camera (`movement`) | Pick it when |
| --- | --- |
| `steady` (default) | in doubt |
| `glide` | a calm, premium product, few beats |
| `snap` | a short clip for social |
| `follow` | a form or panel with many small steps |
| `still` | a dense page, or the picture itself is the point |

| Cursor (`cursor: { … }`) | Pick it when |
| --- | --- |
| `style: 'arrow'` (default), `'system'`, `'dot'` | a desktop UI |
| `style: 'touch'` | `--style vertical`, or an app people use by touch; keep it `'medium'`, a large one hides what it taps |
| `size: 'large'` | square, a small embed, or dark buttons, on which a small dark pointer gets lost (aim at the edge too: `click(button, { ax: 0.85, ay: 0.7 })`) |
| `click: 'ring'` (default) | almost always; `'ripple'` and `'ink'` cover what is pressed, so only for large light controls |
| `name`, `avatar` | the user asks for one, or shows two people at work |

## 3. Write the scene

One feature, 12 to 20 s, three or four beats, each one cause and its effect.

- **Open on something worth a look.** The first frame is what a feed shows: start with content in the app, not an empty
  page, and put `cursor: { x, y }` near the first click, so something happens within a second.
- **Get close.** `await d.focus(control)` while typing or picking, `await d.frame(['.control', '.result'])` for a
  control and what it changes, `d.wide()` for the whole page. Text the viewer must read should never be in a wide shot of
  a large page. Name a shot (`'medium'`, `'close'`, `'detail'`) when the default doesn't suit; never pass a zoom,
  duration or curve.
- **Use the Director for every action,** so it shows: `click`, `type`, `drag` (a slider), `dragTo` (a card, a drawing on
  a canvas, a dial: to a point `{ x, y }`; SOP, "A canvas"), `dropFiles`, `select` (native `<select>` too), `key('Meta+K')`. For an app
  that checks the platform, `key('Mod+K', { show: 'Meta+K' })`.
- **Check each beat** with `await d.until(() => locator.isVisible(), 'what went wrong')`, so a broken flow fails.
- **Wait with `d.hold(600)`,** never `waitForTimeout`. After a click that opens another page, go on with the next call:
  it waits for its target.
- **Caption each beat** with `d.caption('A few words')` as it starts, not after. Say what the viewer gets, in the app's
  language. Use `d.annotate(target, text)` for a note about one thing. The words are the user's: show them your drafts.
- **End on the result,** full and moving if it can: the last frame is the cover. Leave nothing selected or half open.

## 4. Draft until it is right

`npx evertake --draft <scene>` (add the `--style`) takes about 10 s and plays the scene exactly as the final will. It
prints each beat with its time, `!` lines for what it measured to be wrong, and the path of a storyboard: the picture
before and after each beat, every tile as wide as a video on a phone. Look at the storyboard. Fix everything you find in
one go, then draft again, until there is no `!` line that matters and all of these hold:

- The first second shows the product, and something moves in it.
- In every beat the control, the cursor and the result are in shot, and nothing is cut off at the window's edge.
- The text that matters can be read in the storyboard as it is. If not, get closer, or narrow the page (`--page 800` to
  try one) until just before the app's layout breaks.
- Each caption is up while its action happens. One that would go by too fast is held for you, and the draft says so.
- The app's own fonts and images are there. A cloud machine lacks fonts such as Georgia and may block a CDN: serve a web
  font from `node_modules` with `page.route` in `setup`, and tell the user when a system font is a substitute.
- 12 to 20 s, and the last frame could be the poster.

Everything else about the look is settled here too, while a try costs seconds: `--look`, `--accent`, `--movement`,
`--cursor` and `--page` each work on a draft. For one frame at full size:
`ffmpeg -ss 4 -i demos/draft/<scene>.mp4 -frames:v 1 frame.png`. A draft has 10 frames a second, so its motion is choppy;
the final's is not, and needs no preview of its own.

## 5. Final and delivery

Record once: `npx evertake <scene>` with the same flags, a few minutes. Look at two full frames of it, since it is
rendered at twice the draft's scale. Record again only for something wrong in the picture, not for a change of taste.
Then give the user the MP4, the caption words to approve, and which look, format and camera you chose and
why, in a line. `--publish <dir>` copies MP4s, GIFs and covers out. Videos are gitignored; commit only scene and config
changes. With `.github/workflows/demos.yml`, every pull request re-records the scenes and comments the changed ones.

Only when asked: `--click-sound`; sounds on the page's actions (SOP section 1, "Sounds on actions": the `felt` set, few sounds, most small changes silent, no `volume` on built-in ones); a spec cut (`styles.spec`, SOP section 4); a before and after comparison (SOP section
5: `mode: 'sequential'` for a fix, `'together'` for a tip).

## Don'ts

- No Playwright `recordVideo`, no larger viewport and no CSS zoom for sharper push-ins: each frame is already rendered at
  the scale its shot needs.
- No `page.mouse` or `page.keyboard` for something the Director does. Holding a modifier through several `key()` calls is
  the exception.
- No duration or curve at a call site: change the movement style.
- Don't edit the recorder inside a project. Open an issue on evertake (github.com/atom63/evertake).
