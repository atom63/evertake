# Working on evertake

evertake records scripted demo videos of web UIs: Playwright drives the page, ffmpeg encodes. This file is for
agents changing evertake itself; agents using it in a project read `skills/record-ui-demo/SKILL.md` and `SOP.md`.

## Map

| Path | Contents |
| --- | --- |
| `src/director.ts` | the `Director` a scene's `run` gets: cursor, clicks, drags, typing, camera calls, frame capture |
| `src/movement.ts` | camera movement styles, the tokens they are built from, and how a shot is fitted to its target |
| `src/camera.ts`, `src/motion.ts` | a camera move and the curves, and the ffmpeg filter that renders it |
| `src/captions.ts`, `src/annotate.ts` | caption bands, SRT, reading time; annotation bubbles |
| `src/layer.ts` | the top-layer element that holds everything evertake draws in the page, a shadow root so that no page style reaches it, and the one way in: `__demoStyle(css)` and `__demoDraw(className, html)` |
| `src/spec.ts` | the spec style's marks: outlines and measurements |
| `src/globals.d.ts` | types for the functions evertake puts on the page's `window` |
| `src/draw.ts` | what everything drawn around the page shares: boxes, type faces, HTML escaping, a blank page to draw on |
| `src/ffmpeg.ts` | running ffmpeg, and `Graph`: inputs, labels, chains and the one encode for every video |
| `src/transition.ts` | the page's view transitions: followed on the stepped clock, or refused in a browser that can't draw them |
| `src/run-folder.ts` | each run's own folder for frames |
| `src/video.ts` | the page's `<video>` elements, moved on with the page's clock |
| `src/seekable.ts` | the lossless copy of each page video, all key frames, that makes those seeks quick |
| `src/keys.ts` | `key()`: parsing a combination, the keycaps' look (`KEY_STYLE`) and their overlay |
| `src/native-select.ts` | the list of a native `<select>`, drawn in the page because no screenshot holds the browser's |
| `src/carry.ts` | the picture under the cursor in a native drag, and the chip for dragged files |
| `src/look.ts` | looks: the `Look` contract, layout per format, drawing the ground and captions, caption timing |
| `src/looks/` | the built-in looks, one file each, and their table; `scene.ts` paints the grounds of `daylight`, `dusk`, `paper`, `graphite`, `backlight` and `laptop` pixel by pixel |
| `src/cursor.ts` | the cursor: pointers, sizes, press effects, name and avatar |
| `src/frame.ts` | plain frames in place of a look (`studio`, `browser`, `bare`): layout, stage and mask, ffmpeg chain |
| `fonts/` | the looks' typefaces (woff2, SIL OFL; keep each licence file) |
| `src/sound.ts` | the click sound and the named sounds of the page and the scene: trimming and aligning, the mixed track |
| `src/sound-effects.ts` | the built-in named sounds, one function each |
| `src/compare.ts` | before and after videos (`recordComparison`, `composeComparison`) |
| `src/pair.ts` | a comparison in a look: where its two windows, labels, code cards and headline go, and their type |
| `src/pr.ts` | `evertake pr`: classify scenes between two runs, the side-by-side videos, the comment |
| `src/setup.ts`, `src/serve.ts` | `init`, `doctor`, the Chromium launch, `serve()` for dev commands and `serveFolder()` for plain files |
| `src/draft.ts` | `--draft`: which moments its storyboard shows, and the checks on a scene |
| `src/sheet.ts` | the pictures of `evertake sheet` and the storyboard |
| `src/cli.ts` | the CLI; its help is the doc comment at the top |
| `action.yml`, `action/` | the GitHub Action (composite) that runs `evertake pr` on pull requests |
| `docs/` | the commands, config and action inputs, for people: update them with `src/cli.ts`, `src/config.ts` and `action.yml` |
| `templates/`, `skills/` | what `init` copies into a project |
| `examples/shortlist` | the example people see first: an app with a login, seed data, a board and shortcuts |
| `bench/` | the README's frame-rate test: one self-playing page, filmed by evertake and other recorders, and its results |
| `site/` | the website, evertake.atom63.io: its own package, not on npm; read `site/README.md` first |
| `.github/readme/` | the README's images. It shows the copies at https://evertake.atom63.io/readme/, which the site's build takes from here on every merge |
| `examples/basic` | one small page per feature, for the e2e test and the action's own run |

## Adding to the video's design

Each axis is a table, and `pnpm test` checks every entry in it:

- **A look:** a file in `src/looks/` that exports a `Look`, and a line in `src/looks/index.ts`. Give all three formats,
  keep `captions` clear of `window`, build colours from `--accent` with `oklch(from …)`, and write the caption's
  entrance as a CSS animation. Preview it in `default`, `square` and `vertical`, with a long caption, a Chinese one and
  none at all, then a comparison in each format (`src/pair.ts` places it; the look needs no code for it).
- **A camera movement style:** an entry in `MOVEMENTS` in `src/movement.ts`, every number from a token table, and a row in
  SOP.md's "Camera movement" table.
- **A sound:** an entry in `SOUND_EFFECTS` in `src/sound-effects.ts`, and its name in SOP.md's "Sounds on actions".
- **A pointer or a press effect:** an entry in `POINTERS` or `EFFECTS` in `src/cursor.ts`.

## Checks

```bash
pnpm typecheck && pnpm build && pnpm test   # pure checks, no browser
node scripts/e2e.mjs                        # records the examples for real (Chromium and ffmpeg)
```

`pnpm test` (scripts/self-check.ts) covers the maths and text: curves, camera legs, captions, the PR comment, the
app guess. Add a case there for any pure function you change. The e2e test runs in CI.

CI runs only what a change needs, and `ci-ok` is the check that main requires: put a new job in its `needs`. It runs on
GitHub-hosted runners. Never add a self-hosted runner to this repository: it is public, and a fork's pull
request could run code on that machine.

## Releases

To prepare a release, run `pnpm changeset version` and commit the result in a pull request. When it is merged,
`.github/workflows/publish.yml` builds, tests and stages the version on npm. Nobody can install it until YZ approves it
with 2FA on npmjs.com, under Staged Packages, so merge a version only with YZ's go-ahead.

It uses the `NPM_TOKEN` secret, a token that may only stage and only this package. If a run fails because the token has
expired, YZ replaces it. Never print it, and never use a token that can publish directly.

Once npm has the version as `latest`, `.github/workflows/release.yml` publishes the GitHub release, with the notes from
CHANGELOG.md, and moves the `v0` tag that people's workflows use. It looks every hour; start it by hand to skip the wait.
Don't merge a workflow change between a version's commit and its release: GitHub would refuse the release.

## Rules

- One movement style per video: scenes name a shot, and no call site gets its own zoom, duration or easing.
- Frames are captured at the scale their shot needs; never Playwright's `recordVideo` or the CDP screencast.
- evertake installs no system packages: it names the command (`ffmpegInstallHint`) and lets the person run it.
- A change to the package carries a changeset (`pnpm changeset`). Commits use Conventional Commit titles.
