# Commands

Run these in the folder that has your `demo.config.ts`, with `npx evertake` (or `pnpm evertake`, `yarn evertake`,
`bunx evertake`). `npx evertake --help` prints the list for the version you have.

## Set up

| Command | Does |
| --- | --- |
| `evertake init` | Adds evertake and Playwright, a config that starts your app, a first scene, an agent skill for Claude Code (`.claude/skills`), Codex and Gemini CLI (`.agents/skills`), a pull request workflow and Chromium. It also adds a `demo` script to `package.json` and `demos/` to `.gitignore`. Files you already have are kept. |
| `evertake init --force` | Overwrites those files. |
| `evertake init --skip-install` | The same, without installing dependencies or Chromium. |
| `evertake doctor` | Checks Node, ffmpeg, Playwright, Chromium and the config, and names the fix for each gap. |

## Record

Name one or more scenes, or none to record them all.

| Command | Does |
| --- | --- |
| `evertake --list` | Lists the scenes. |
| `evertake --draft <scene>` | For writing a scene, in about 10 seconds: a storyboard and a list of what to fix, in `demos/draft/`. |
| `evertake --preview <scene>` | A 960 px pass that moves like the final, in `demos/preview/`. |
| `evertake [scene…]` | The final: a 60 fps MP4, 1920 px wide, and a JPEG cover, in `demos/`. A video with captions also gets an `.srt`. |

A scene that fails leaves `<scene>.failed.png`, the page where it stopped (a comparison leaves only its error), and the run
exits with 1. The other scenes
still record.

## Shape

| Flag | Does |
| --- | --- |
| `--style square` | 1:1, 1440 × 1440, for feeds. |
| `--style vertical` | 9:16, 1080 × 1920, for Shorts, Reels and TikTok. Your page has to lay out at phone width. |
| `--style spec` | One change per beat, with marks on the control. Only for scenes with a [`spec` script](https://github.com/atom63/evertake/blob/main/SOP.md#4-spec-style-optional). |
| `--gif` | Also a GIF of each video, 720 px wide at 12 fps. |

## Look

These go over the [config](https://github.com/atom63/evertake/blob/main/docs/config.md) for one run.

| Flag | Does |
| --- | --- |
| `--look <name>` | `daylight` (default), `dusk`, `paper`, `paper-dark`, `graphite`, `backlight`, `poster`, `keynote`, `split`, `laptop`, `blueprint`, `steps`, `chat`, `chapters`, `block` or `edge`, or one of your own. |
| `--accent <colour>` | The brand colour the look is built from, any CSS colour. |
| `--page <width>` | The page's width in the look, in CSS pixels. Narrower makes your app's UI larger. From 280 to 3000. |
| `--frame <style>` | A plain frame in place of a look: `studio`, `browser`, `bare` or `none`. |
| `--movement <style>` | How the camera moves: `steady` (default), `glide`, `snap`, `follow` or `still`. |
| `--cursor <style>` | `arrow` (default), `system`, `dot` or `touch`. |
| `--cursor-size <size>` | `small`, `medium` (default; `large` in `block` and `edge`), `large`, or a number from 0.5 to 4: `2` is twice `medium`. |
| `--click <effect>` | What a press shows: `ring` (default), `ripple`, `ink` or `none`. |
| `--click-sound` | A click on every mouse press. Without it, videos have no audio track. |

`--frame` turns the look off, so it can't go with `--look`, `--accent` or `--page`. `--page` doesn't work with
`--style spec`.

`evertake looks` and `evertake movements` list the built-in ones, a line each.

## Output

| Command or flag | Does |
| --- | --- |
| `evertake sheet <video.mp4> [out.jpg]` | A contact sheet of any video, with times. |
| `--reel` | Also joins the run's videos into `reel.mp4`. |
| `--publish <dir>` | Also copies the MP4s and covers to a folder, with the GIFs and the reel if you asked for them. |
| `--out <dir>` | Writes to this folder instead. Drafts and previews then go there too. |
| `--config <file>` | Another config file. Default `demo.config.ts`. |

## Pull requests

The [GitHub Action](https://github.com/atom63/evertake/blob/main/docs/action.md) runs these for you. By hand:

```bash
npx evertake --preview --manifest head.json --out demos/head       # on the branch
npx evertake --preview --manifest base.json --out demos/base       # on the base checkout
npx evertake pr --head head.json --base ../base/base.json --out demos/pr   # side by side, GIFs, comment.md, summary.json
```

`--base` is the path to the file the base checkout wrote; without that file every scene counts as new. The action also
records both sides with `--frame none`.

| Flag | Does |
| --- | --- |
| `--manifest <file>` | Writes a JSON record of the run, for `evertake pr`. |
| `--media-url <url>` | `pr`: where the comment's files are served from; `{file}` in it is the file's name. |
| `--run-url <url>`, `--sha <sha>` | `pr`: the CI run and the commit the comment names. |
| `--base-note <text>` | `pr`: why there is no base to compare with. |

## Environment

| Variable | Does |
| --- | --- |
| `CHROMIUM_PATH` | A Chrome or Chromium to use instead of Playwright's. |
| `DEMO_DEBUG=1` | Prints the stack trace when a run stops, and timings of the frames. |
