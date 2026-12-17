# evertake

**Product demos that never go stale.**

Script a demo once against your real web app. evertake drives the real UI with Playwright, shows every move
with a fake cursor, pushes in with one smooth camera move and writes a sharp 60 fps MP4. When the UI changes,
the same script records it again: on your machine, or on every pull request.

<!-- The launch video (recorded with evertake) goes here. -->

- **Your real app, not a mock.** Clicks, drags, wheel scrolls and typing happen in the actual UI, and the cursor
  shows exactly what happened.
- **Re-recorded on every change.** One command re-records every video. In CI, a scene that no longer runs fails
  the check, so a demo can't silently go out of date.
- **Before and after.** Record the same input on two versions of the UI and get them side by side, with a
  headline, labels and an optional code card.
- **Made to be watched.** Push-ins are re-rendered at their zoom, not upscaled; every camera move shares one
  curve; page stalls are cut; captions read with the sound off.

## Quick start

```bash
npm i -D --save-exact evertake playwright
npx playwright install chromium
npx evertake init                       # demo.config.ts, demo/scenes.ts, an agent skill
npx evertake --preview first-feature    # demos/preview/first-feature.mp4
npx evertake                            # every scene, final quality: demos/<scene>.mp4
```

Needs Node 20+ and ffmpeg on PATH. Or ask your coding agent: `init` puts a skill in `.claude/skills/` that
tells it how to write and check a scene.

## A scene

```ts
import type { Scene } from 'evertake'

export const scenes: Scene[] = [{
  id: 'rings',
  title: 'Rings',
  async setup(page, baseUrl) {            // not filmed
    await page.goto(baseUrl)
    await page.waitForSelector('canvas')
  },
  async run(d) {                          // filmed
    await d.hold(500)
    await d.focus(d.page.locator('#word'), 1.8)          // cause: push in on the control
    await d.type(d.page.locator('#word'), 'loop', 140)
    await d.frame(['canvas', { at: 'aside', axis: 'x' }]) // effect: control and result in one shot
    await d.drag(d.slider('Rings'), [1, 0.15, 0.8])      // a structural setting, end to end
    await d.click(d.page.getByRole('button', { name: 'Play' }))
    d.wide()
    await d.hold(2500)                                   // end on motion
  },
}]
```

## Config

`demo.config.ts` is the only contract. It is TypeScript, loaded as is: no build step, no loader flag.

```ts
import { defineConfig, EASE_IN_OUT } from 'evertake'
import { scenes } from './demo/scenes'

export default defineConfig({
  scenes,
  server: 'http://localhost:5173',             // or async () => ({ url, close })
  motion: { ease: EASE_IN_OUT, seconds: 0.8 }, // optional: your app's own motion token
  cursorColor: '#2C7FFF',                      // optional: your brand colour (default near-black)
  sceneFiles: ['demo/scenes.ts'],
})
```

Pin an exact version, so re-records are reproducible.

## How it compares

|  | Records your real app | Scripted, re-records | Drags and typing show | Before / after |
| --- | --- | --- | --- | --- |
| **evertake** | yes | yes | yes | yes |
| Screen Studio, OpenScreen, Recordly | yes | no (manual) | yes | no |
| Trace-to-video tools (playwright-recast and others) | yes | yes | cursor jumps between clicks | no |
| Generated videos (Remotion, HyperFrames) | no (rebuilt UI) | yes | n/a | by hand |

evertake records web UIs only: anything Playwright can open. Native apps are not supported yet.

## Docs

- **[SOP.md](./SOP.md)**: the procedure and the rules, for people and agents alike. Start here.
- **[skills/record-ui-demo/SKILL.md](./skills/record-ui-demo/SKILL.md)**: the agent skill `init` installs.
- **[examples/basic](./examples/basic)**: a one-file app, a scene that uses every feature, and two comparisons.

## Developing

```bash
pnpm install
pnpm typecheck && pnpm build && pnpm test
pnpm example                                   # records the example's previews (needs Chromium and ffmpeg)
```

Every change to the package carries a changeset (`pnpm changeset`). For its first month evertake takes issues,
not pull requests.

evertake began as `@atom63/demo-recorder`, the demo recorder of the Atom63 design system.

## License

MIT
