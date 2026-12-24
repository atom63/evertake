# evertake

**Product demos that never go stale.**

Script a demo once against your real web app. evertake drives the real UI with Playwright, shows every move
with a fake cursor, pushes in with one smooth camera move and writes a sharp 60 fps MP4. When the UI changes,
the same script records it again: on your machine, or on every pull request.

<!-- The launch video (recorded with evertake) goes here. -->

- **Your real app, not a mock.** Clicks, drags, file drops, wheel scrolls and typing happen in the actual UI, and
  the cursor shows exactly what happened. Shortcuts show on screen as you press them.
- **Re-recorded on every change.** One command re-records every video. In CI, a scene that no longer runs fails
  the check, so a demo can't silently go out of date.
- **Before and after.** Record the same input on two versions of the UI and get them side by side, with a
  headline, labels and an optional code card.
- **Made to be watched.** Push-ins are re-rendered at their zoom, not upscaled; every camera move shares one
  curve; page stalls are cut; captions read with the sound off.
- **Designed, not just padded.** Five looks set the ground, the window, the captions' type and how they move, in
  16:9, 1:1 and 9:16. Give your brand colour and pick one, or write your own in one file. The page is sized to
  fill its window, so nothing is cropped.

## 60 real frames per second, even on a slow machine

By default, evertake steps your page's clock and waits for each frame before filming it, so none are dropped. We filmed
the same animated page with each tool on a 4-core Linux machine and counted the distinct frames.

| Tool | Distinct frames per second |
| --- | --- |
| **evertake** | 60 |
| Playwright recorder, MP4 set to 60 fps | 45–49 |
| clipwise | 30, its default |
| pagecast, playcast | 25, their default |

On 2 cores, evertake still gets 60 and Playwright gets 33–38.

The trade-off is time: a 12-second video takes evertake 43 seconds, and the others 12 to 37.
[Run the test yourself](./bench/run.mjs).

## Quick start

```bash
npx evertake init                       # adds evertake + playwright, a config that starts your app,
                                        # a first scene, an agent skill, a PR workflow and Chromium
npx evertake --draft first-feature      # about 10 s: a storyboard and what to fix, in demos/draft/
npx evertake                            # every scene, final quality: demos/<scene>.mp4
npx evertake --style vertical --gif     # 9:16 phone cut (1080×1920) and a GIF of each
```

Needs Node 20+ and ffmpeg on PATH (`init` names the install command if it is missing; `npx evertake doctor`
checks everything again). Or ask your coding agent: `init` puts a skill in `.claude/skills/` that
tells it how to write and check a scene.

## With a coding agent

`init` installs a skill (`.claude/skills/record-ui-demo/SKILL.md`) that teaches the agent the whole loop: pick
or write a scene, draft it in about 10 seconds, read its storyboard, fix what looks wrong, record the final.
Ask in your own words:

> Record a demo of the new export dialog.
> The filter bar changed; update its demo.
> Make a before and after of the dark mode fix.

The agent checks its own work: `evertake --draft` plays the scene in seconds and gives it a storyboard it can read and a list of what to fix,
a scene that stops working fails with a screenshot of where it stopped, and `evertake doctor` names any
missing piece of the machine with the command that fixes it.

## Commands

| Command | Does |
| --- | --- |
| `evertake init` | sets a project up (dependencies, config, first scene, skill, PR workflow, Chromium) |
| `evertake doctor` | checks Node, ffmpeg, Playwright, Chromium and the config |
| `evertake --list` | lists the scenes |
| `evertake --draft <scene>` | about 10 s: a storyboard and a list of what to fix, for writing a scene |
| `evertake --preview <scene>` | 960 px pass that moves like the final |
| `evertake [scene…]` | final videos: 1920 px, 60 fps MP4 and a JPEG cover each |
| `evertake --look <name>` | the finished look: `aura` (default), `poster`, `blueprint`, `steps`, `night`, `block` or `glass` |
| `evertake --accent <colour>` | the brand colour the look is built from |
| `evertake --cursor <style>` | `arrow` (default), `system`, `dot` or `touch` |
| `evertake --cursor-size <size>` | `small`, `medium` (default), `large`, or a number such as `2` |
| `evertake --click <effect>` | what a press shows: `ring` (default), `ripple`, `ink` or `none` |
| `evertake --style square` | 1:1, 1440×1440, for feeds |
| `evertake --style vertical` | 9:16, 1080×1920, for Shorts, Reels and TikTok |
| `evertake --gif` | a GIF next to each video, for READMEs and issues |
| `evertake --click-sound` | a click sound on every mouse press (default: no audio) |
| `evertake --frame <style>` | a plain frame in place of a look: `studio`, `browser`, `bare` or `none` |
| `evertake sheet <video>` | a contact sheet of a video, to review it |
| `evertake pr --head … --base …` | a pull request's changed demos side by side, and its comment |

## A scene

This one is cut down from [examples/shortlist](./examples/shortlist), a feedback board with a login:

```ts
import type { Scene } from 'evertake'

export const scenes: Scene[] = [{
  id: 'roadmap',
  title: 'Drag it to shipped',
  async setup(page, baseUrl) {            // not filmed: sign in, then open the page
    await page.request.post(`${baseUrl}api/login`, { data: TEST_USER })
    await page.goto(`${baseUrl}roadmap`)
    await page.waitForSelector('.card')
  },
  async run(d) {                          // filmed
    const card = (title: string) => d.page.locator('.card', { hasText: title })
    d.caption('Ship it, and everyone who asked hears')
    await d.hold(500)
    // push in on the two columns
    await d.frame(['[data-column=building] .cards', '[data-column=shipped] .cards'])
    await d.dragTo(card('Google Calendar sync'), card('Text reminders'))
    d.wide()                              // pull back to the result
    await d.hold(2500)                    // end on motion
  },
}]
```

Your app needs a login and data worth filming: [SOP.md, "An app with a login"](./SOP.md#an-app-with-a-login-and-data)
has the recipe.

Cards, files and shortcuts take one line each:

```ts
await d.dragTo(card, d.page.locator('#done'))      // a card, a list row, a node: native or pointer drags
await d.dropFiles(d.page.locator('.dropzone'), 'demo/report.csv') // the real file, dragged in from outside
await d.key('Meta+K')                              // pressed in the page, shown as ⌘ K
```

## Config

`demo.config.ts` is the only contract. It is TypeScript, loaded as is: no build step, no loader flag.

```ts
import { defineConfig, EASE_IN_OUT_STRONG } from 'evertake'
import { scenes } from './demo/scenes'

export default defineConfig({
  scenes,
  server: 'http://localhost:5173',             // or () => serve('npm run dev'), or serveFolder('.')
  movement: 'steady',                          // optional: how the camera moves: 'glide', 'snap', 'follow', 'still'
  motion: { ease: EASE_IN_OUT_STRONG, seconds: 0.8 }, // optional: your app's own curve and length, over the movement's
  look: { name: 'aura', accent: '#2C7FFF' },   // optional: 'poster', 'blueprint', 'steps', 'night', 'block', 'glass', or one of your `looks`
  cursor: { style: 'arrow', size: 'large', name: 'Mia', avatar: 'mia.png', click: 'ripple' }, // optional
  clickSound: true,                            // optional: or 'click.wav', or { file, volume } (default: no audio)
  sceneFiles: ['demo/scenes.ts'],
})
```

`init` pins exact versions of evertake and Playwright, so a re-record changes only when your UI does.

## GitHub Action

On every pull request, the action records your scenes on the branch and on its base, and posts one comment
(updated on each push):

- **Changed** scenes play side by side, before and after, as a GIF that links to the MP4.
- **New** scenes show as they record; **removed** ones are listed.
- **Broken** scenes (a selector moved, a flow changed) show the error and the page when it failed, and fail the
  check, so a demo can't silently go stale.
- Scenes with no visible change are folded away. A very faint one, such as a slightly rounder corner, can be missed.

`evertake init` writes this workflow to `.github/workflows/demos.yml`:

```yaml
on: pull_request
permissions:
  contents: write # the evertake-media branch holds the comment's GIFs
  pull-requests: write # the comment
jobs:
  demos:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - uses: atom63/evertake@v0
```

| Input | Default | |
| --- | --- | --- |
| `working-directory` | `.` | Where `demo.config.ts` and the `evertake` dependency are. |
| `scenes` | every scene | Scene ids, separated by spaces. |
| `preview` | `true` | The fast 960 px pass. `false` records finals. |
| `frame` | `none` | The frame on review videos; empty uses the config's. |
| `install` | `auto` | Picks pnpm, yarn, bun or npm from the lockfile; `none` if you install first. |
| `build` | | Run after installing, on both branches (build the app the config serves). |
| `compare` | `true` | Also record the base branch. |
| `comment` | `true` | Post the comment. |
| `media-branch` | `evertake-media` | Where the GIFs go, one folder per pull request. Empty: the run's artifact only. |
| `fail-on-broken` | `true` | Fail the check when a scene no longer runs. |

Outputs: `changed`, `broken` and `comment` (the comment's Markdown file). Pull requests from forks get the job
summary and the artifact, not a comment: their token can't write. Every run also uploads the videos as an
artifact. The media branch keeps only each pull request's latest run; delete it whenever you like.

## How it compares

|  | Records your real app | Scripted, re-records | Drags and typing show | Before / after |
| --- | --- | --- | --- | --- |
| **evertake** | yes | yes | yes | yes |
| Screen Studio, OpenScreen, Recordly | yes | no (manual) | yes | no |
| clipwise | yes | yes | typing, no drags | no |
| screenci (renders in its cloud) | yes | yes | yes | no |
| playwright-recast (from Playwright traces) | yes | yes | yes | no |
| Generated videos (Remotion, HyperFrames) | no (rebuilt UI) | yes | n/a | by hand |

evertake records web UIs only: anything Playwright can open. Native apps are not supported yet.

## Docs

- **[SOP.md](./SOP.md)**: the procedure and the rules, for people and agents alike. Start here.
- **[skills/record-ui-demo/SKILL.md](./skills/record-ui-demo/SKILL.md)**: the agent skill `init` installs.
- **[examples/shortlist](./examples/shortlist)**: a feedback board with a login, seed data, a form, a roadmap you drag
  cards on and ⌘K. Three scenes, like the ones you would write for your own product.
- **[examples/basic](./examples/basic)**: one small page per feature.

## Developing

```bash
pnpm install
pnpm typecheck && pnpm build && pnpm test
pnpm example                                   # records examples/shortlist as previews (needs Chromium and ffmpeg)
```

Every change to the package carries a changeset (`pnpm changeset`). For its first month evertake takes issues,
not pull requests.

evertake began as `@atom63/demo-recorder`, the demo recorder of the Atom63 design system.

## License

MIT
