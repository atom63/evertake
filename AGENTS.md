# Working on evertake

evertake records scripted demo videos of web UIs: Playwright drives the page, ffmpeg encodes. This file is for
agents changing evertake itself; agents using it in a project read `skills/record-ui-demo/SKILL.md` and `SOP.md`.

## Map

| Path | Contents |
| --- | --- |
| `src/director.ts` | the `Director` a scene's `run` gets: cursor, clicks, drags, typing, camera calls, frame capture |
| `src/camera.ts`, `src/motion.ts` | the one camera move and its curve, and the ffmpeg filter that renders it |
| `src/captions.ts`, `src/annotate.ts` | caption bands, SRT, reading time; annotation bubbles |
| `src/layer.ts` | the top-layer element that holds everything evertake draws in the page |
| `src/keys.ts` | `key()`: parsing a combination, the keycaps' look (`KEY_STYLE`) and their overlay |
| `src/carry.ts` | the picture under the cursor in a native drag, and the chip for dragged files |
| `src/frame.ts` | the window around a recording (`studio`, `browser`, `bare`): layout, stage and mask, ffmpeg chain |
| `src/sound.ts` | the optional click sound: the built-in click, trimming and aligning a file, the mixed track |
| `src/compare.ts` | before and after videos (`recordComparison`, `composeComparison`) |
| `src/pr.ts` | `evertake pr`: classify scenes between two runs, the side-by-side videos, the comment |
| `src/setup.ts`, `src/serve.ts` | `init`, `doctor`, the Chromium launch, and `serve()` for dev commands |
| `src/cli.ts` | the CLI; its help is the doc comment at the top |
| `action.yml`, `action/` | the GitHub Action (composite) that runs `evertake pr` on pull requests |
| `templates/`, `skills/` | what `init` copies into a project |
| `examples/basic` | the example app and scenes the e2e test records |

## Checks

```bash
pnpm typecheck && pnpm build && pnpm test   # pure checks, no browser
node scripts/e2e.mjs                        # records the example for real (Chromium and ffmpeg)
```

`pnpm test` (scripts/self-check.ts) covers the maths and text: curves, camera legs, captions, the PR comment, the
app guess. Add a case there for any pure function you change. The e2e test runs in CI.

Until launch, CI runs on a self-hosted runner on YZ's Mac mini (labels `self-hosted`, `macOS`, `evertake`), because
GitHub-hosted runners don't start for this account. Before the repo goes public, switch
`ci.yml`, `action.yml` and `publish.yml` in `.github/workflows/` back to `ubuntu-latest`: on a public repo a fork's
pull request could run code on that machine.

## Releases

Merging a pull request that raises `version` in `package.json` stages it on npm (`.github/workflows/publish.yml`). It
is public once YZ approves it with 2FA under Staged Packages on npmjs.com. To prepare one, run `pnpm changeset version`
and commit the result. Until the `NPM_STAGE_TOKEN` secret is set, the
workflow skips. Don't add a token that can publish directly.

## Rules

- One camera move, one curve: no call site gets its own duration or easing.
- Frames are captured at the scale their shot needs; never Playwright's `recordVideo` or the CDP screencast.
- evertake installs no system packages: it names the command (`ffmpegInstallHint`) and lets the person run it.
- A change to the package carries a changeset (`pnpm changeset`). Commits use Conventional Commit titles.
