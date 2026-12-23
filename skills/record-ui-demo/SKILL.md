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
| `aura` (default) | in doubt; a product page; a form or table people should read |
| `poster` | a launch post: a few strong words, a simple picture |
| `steps` | three or more captioned steps; its window is a third smaller, so not for dense UI |
| `blueprint` | a design or CSS detail with values (`param  from → to`) in the caption's second line |
| `night` | a dark UI (set `context: { colorScheme: 'dark' }`; for a light UI, `'light'`) |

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

## 4. Preview, look, fix

`npx evertake --preview <scene>` (add the `--style`), then `npx evertake sheet demos/preview/<scene>.mp4` and look at the
sheet. Look at two or three full frames as well (`ffmpeg -ss 4 -i <mp4> -frames:v 1 frame.png`). Fix, and preview again,
until all of these hold:

- The first second shows the product, and something moves in it.
- In every beat the control, the cursor and the result are in shot, and nothing is cut off at the window's edge.
- The smallest text that matters can be read with the frame shrunk to a phone, about 400 px wide. If not, narrow the
  page (`--page 800` to try one) until just before the app's layout breaks, or get closer.
- Each caption is up while its action happens, and there is no `needs … s to read` warning.
- No stretch over a second where nothing changes, except the end.
- The app's own fonts and images are there. A cloud machine lacks fonts such as Georgia and may block a CDN: serve a web
  font from `node_modules` with `page.route` in `setup`, and tell the user when a system font is a substitute.
- 12 to 20 s, and the last frame could be the poster.

When the user hasn't chosen a look, preview a second one and compare.

## 5. Final and delivery

`npx evertake <scene>` with the same flags. Check two full frames of the final too: it is rendered at another scale than
the preview. Then give the user the MP4, the caption words to approve, and which look, format and camera you chose and
why, in a line. `--publish <dir>` copies MP4s, GIFs and covers out. Videos are gitignored; commit only scene and config
changes. With `.github/workflows/demos.yml`, every pull request re-records the scenes and comments the changed ones.

Only when asked: `--click-sound`; a spec cut (`styles.spec`, SOP section 4); a before and after comparison (SOP section
5: `mode: 'sequential'` for a fix, `'together'` for a tip).

## Don'ts

- No Playwright `recordVideo`, no larger viewport and no CSS zoom for sharper push-ins: each frame is already rendered at
  the scale its shot needs.
- No `page.mouse` or `page.keyboard` for something the Director does. Holding a modifier through several `key()` calls is
  the exception.
- No duration or curve at a call site: change the movement style.
- Don't edit the recorder inside a project. Open an issue on evertake (github.com/atom63/evertake).
