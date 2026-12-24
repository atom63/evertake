# GitHub Action

On every pull request, the action records your scenes on the branch and on its base. It posts one comment and updates it
on each push:

- **Changed** scenes play side by side, before and after, as a GIF that links to the MP4.
- **New** scenes show as they record. **Removed** ones are listed.
- **Broken** scenes show the error and the page where they stopped, and fail the check.
- Scenes with no visible change are folded away. A very faint change, such as a slightly rounder corner, can be missed.

## Workflow

`npx evertake init` writes this to `.github/workflows/demos.yml`. evertake and Playwright have to be in your
`devDependencies`, which `init` also does. In a monorepo, move the file to the repository's root and set
`working-directory` to your app's folder.

```yaml
name: demos
on:
  pull_request:

permissions:
  contents: write # the evertake-media branch holds the comment's GIFs
  pull-requests: write # the comment

concurrency:
  group: demos-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  demos:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - uses: atom63/evertake@v0
```

The action installs Chromium, and ffmpeg on Linux when it is missing.

## Inputs

| Input | Default | |
| --- | --- | --- |
| `working-directory` | `.` | The folder with `demo.config.ts` and the `package.json` that depends on evertake. |
| `config` | `demo.config.ts` | The config file, from `working-directory`. |
| `scenes` | every scene | Scene ids, separated by spaces. |
| `preview` | `true` | The fast 960 px pass. `false` records finals. |
| `frame` | `none` | The frame on the review videos. Empty uses the config's look or frame. |
| `install` | `auto` | Picks pnpm, yarn, bun or npm from the lockfile. Or your own command, or `none` if you install first. |
| `build` | | A command to run after installing, on both branches: build the app, say. |
| `compare` | `true` | Also records the base branch. |
| `comment` | `true` | Posts the comment. |
| `media-branch` | `evertake-media` | The branch for the comment's GIFs and videos. Empty keeps them in the run's artifact only. |
| `fail-on-broken` | `true` | Fails the check when a scene no longer runs. |
| `github-token` | the workflow's token | Needs write access to contents and pull requests. |

bun has to be installed before this step, with `oven-sh/setup-bun`.

## Outputs

| Output | |
| --- | --- |
| `changed` | How many scenes changed, appeared or went away. |
| `broken` | How many scenes failed on the branch. |
| `comment` | The path of the comment's Markdown file. |

## Good to know

- Every run uploads its videos as an artifact and writes the report to the job summary.
- Pull requests from forks and from Dependabot get only those two, not a comment: their token can't write.
- The base's videos are reused for the rest of the day (UTC), so a new push usually records only the branch again.
- The media branch keeps only each pull request's latest run. Delete it whenever you like.
- A host that deploys every branch may try to build the media branch and fail, which changes nothing on your site. The action
  tells Vercel to skip it. On another host, or if your Vercel project's root directory has no `vercel.json`, exclude
  `evertake-media` in the host's settings.
- The same comparison [runs by hand](https://github.com/atom63/evertake/blob/main/docs/commands.md#pull-requests).
