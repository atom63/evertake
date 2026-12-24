<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/hero-dark.png">
    <img src="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/hero-light.png" alt="evertake: stop recording demos by hand." width="100%">
  </picture>
</p>

**evertake is a demo recorder for coding agents.** It clicks through your real web app and saves a 60 fps video, with zooms and captions. You can also write the script and run it yourself.

<a href="https://github.com/atom63/evertake/blob/main/.github/readme/main.mp4">
  <img src="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/main.jpg" alt="Play the video: a slider is dragged and a wall of coloured rings grows to fill the screen" width="100%">
</a>

<p align="center"><sub>Recorded with evertake, from a script. <a href="https://evertake.atom63.io">See more on evertake.atom63.io</a></sub></p>

## Quick start

```bash
npx evertake init                       # adds a first scene and an agent skill
npx evertake --draft first-feature      # a storyboard, in about 10 seconds
npx evertake                            # every scene, in final quality
```

The first scene looks for a `<main>` element and a text field. If your page doesn't have both, edit `demo/scenes.ts`, or ask your coding agent for the demo you want:

```text
Record a demo of the new export dialog.
```

You need Node 20 or later and ffmpeg. `npx evertake doctor` checks what's missing.

## What it records

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/zoom.gif" alt="The camera moves in on a ticket price and a label points at it" width="100%">
      <br><b>Zooms that stay sharp</b><br>The page is rendered again at the zoom, so small text stays readable.
    </td>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/keys.gif" alt="A dark app used only with the keyboard, each shortcut shown on screen" width="100%">
      <br><b>Keyboard shortcuts</b><br>Each shortcut shows on screen as it's pressed.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/drop.gif" alt="A CSV file is dropped on the page and a chart builds itself" width="100%">
      <br><b>Drags and file drops</b><br>The real file, dropped on your real app.
    </td>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/phone.gif" alt="A phone-sized app, swiped with a touch cursor" width="100%">
      <br><b>Made for phones</b><br>9:16, 1:1 or 16:9, with a fingertip for a cursor.
    </td>
  </tr>
</table>

## Record it again when the UI changes

The GitHub Action records your scenes on every pull request, on the branch and on its base, and puts the ones that changed side by side in a comment. If a scene no longer runs, the check fails and shows you where it stopped.

You can also write a before and after yourself. One script runs on both versions:

<img src="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/before-after.gif" alt="The same request typed into two versions of an app. Only the new one shows that it is already on the list" width="100%">

The action is one step in a workflow:

```yaml
- uses: atom63/evertake@v0
```

`npx evertake init` adds the whole workflow for you. [Action options](https://github.com/atom63/evertake/blob/main/docs/action.md)

## A scene is a short script

Your agent writes it, or you do. This one drops a CSV on a page and films the chart:

```ts
import type { Scene } from 'evertake'

export const scenes: Scene[] = [{
  id: 'import-runs',
  title: 'Import your runs',
  async setup(page, baseUrl) {     // not filmed: open the page, sign in if you need to
    await page.goto(baseUrl)
  },
  async run(d) {                   // filmed
    d.caption('drop a file')
    await d.dropFiles(d.page.locator('.dropzone'), 'demo/runs-2026.csv')
    d.caption('the chart builds itself')
    await d.hold(2500)
  },
}]
```

## Looks

The same script in seven looks. Pick one and add your brand colour: `npx evertake --look night --accent '#1f3bff'`

<img src="https://raw.githubusercontent.com/atom63/evertake/main/.github/readme/looks.png" alt="The same frame in seven looks: aura, poster, blueprint, steps, night, block and glass, and a space for your own" width="100%">

Or write your own, in one file.

## 60 real frames per second, even on a slow machine

By default, evertake steps your page's clock and waits for each frame before filming it, so none are dropped. We filmed the same animated page with each tool on a 4-core Linux machine and counted the distinct frames.

| Tool | Distinct frames per second |
| --- | --- |
| **evertake** | **60** |
| Playwright recorder, MP4 set to 60 fps | 45–49 |
| clipwise | 30, its default |
| pagecast, playcast | 25, their default |

On 2 cores, evertake still gets 60 and Playwright gets 33–38.

The trade-off is time: a 12-second video takes evertake 43 seconds, and the others 12 to 37. [Run the test yourself](https://github.com/atom63/evertake/blob/main/bench/run.mjs)

## What it can't do

- It records web apps in Chromium. No native apps, Safari or Firefox.
- It takes longer to record than the video lasts.
- The pull request check can miss a very small change, such as a slightly rounder corner.
- The GPU is off while recording. WebGL didn't work on our cloud machines, and we haven't tried it on a Mac.

## Docs

- [Write and check a scene](https://github.com/atom63/evertake/blob/main/SOP.md), for people and agents
- [Commands](https://github.com/atom63/evertake/blob/main/docs/commands.md)
- [Config](https://github.com/atom63/evertake/blob/main/docs/config.md)
- [GitHub Action](https://github.com/atom63/evertake/blob/main/docs/action.md)
- [Examples](https://github.com/atom63/evertake/tree/main/examples)

## Contributing

For its first month, evertake takes issues, not pull requests.

## License

MIT. Made by [atom63](https://atom63.io), [@atom63_](https://x.com/atom63_) on X.
