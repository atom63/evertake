# The evertake website

The source of [evertake.atom63.io](https://evertake.atom63.io). It isn't part of the npm package, and it has its own
`package.json` and lockfile. Nothing here runs in the repository's CI, and a
pull request that only changes `site/` doesn't start it.

## Change it

```bash
cd site
node build.mjs        # writes dist/
node serve.mjs        # serves it on http://127.0.0.1:4173 with the headers of vercel.json
```

The build needs Node 20 or newer and nothing else. `dist/` is its output and is not in git.

| To change | Edit |
| --- | --- |
| any text, link or meta tag | `src/content.mjs` |
| type, colours, spacing, the recorder's keys | `src/sys.css`: the visual rules are its variables |
| the layout of the page | `src/page.css` |
| the example clips and their loading, paused and failed states | `src/clip.css`, `src/ex.js` |
| what the recorder in the hero does | `src/app.js`, `src/recorder.mjs` |
| icons and other fixed files | `public/` |

Before you open a pull request:

```bash
pnpm install          # Playwright, axe and Prettier, only for the checks
pnpm check            # four screen sizes: errors, overflow, clips playing, accessibility, links
pnpm format
pnpm og               # only if the recorder, the headline or the icon changed: redraws the shared-link picture
```

Set `CHROMIUM` to a browser's path if Playwright has none of its own.

### Visual rules

- The recorder is seen from the front, never in perspective, and every picture of it has the same light.
- Red is for the take key, the time pointer and the recording light. Nothing else on the page is red.
- Hardware has rounded corners; the page around it is square and light grey.
- Text is lower case and direct: say what it is and what it does. Every claim has to be true of the version on npm.
- The hero stays as it is. Each example below it has its own app, its own colour and one thing to show.

## Videos

The 67 videos and stills (28 MB) are not in git, because the GitHub Action downloads this repository on every run.
`media.json` lists them with their SHA-256. The build fetches what is missing into `.media/` and checks every hash. It
looks in the `site-media` release of this repository first, then on the site that is online.

**The release does not exist yet.** Until it does, the site online is the only other copy, so create it before you take
that site down or add a clip. Someone who may create releases runs this once:

```bash
node media.mjs                              # fetch all of them
GITHUB_TOKEN=$(gh auth token) node media.mjs push
```

To record a clip again, with this repository's own evertake:

```bash
pnpm -C .. install && pnpm -C .. build
node clips/record.mjs --preview poster      # a quick look, in clips/demos/
node clips/record.mjs poster                # the real one, encoded into .media/
node media.mjs add                          # update media.json
GITHUB_TOKEN=$(gh auth token) node media.mjs push
```

The scenes are in `clips/scenes.ts` and the small apps they film in `clips/app/`. The duplicates clips film
`examples/shortlist`. Expect small differences from the clips online, which were recorded before the block and glass
looks were built in.

## Pictures of the recorder

They are rendered in Blender by `render/render.sh`, which needs `pip install bpy` and ImageMagick and takes about ten
minutes. `render/layout.py` decides where every block goes, for the renders and for the page. You only need this to
change the shape of the recorder.

## Deploy

The site is the Vercel project `evertake-site`, in the owner's Vercel team, which also holds the DNS of atom63.io. Only
the owner has access. The site has no secrets and no environment variables; `GITHUB_TOKEN` above is your own and is
never stored.

The project is not connected to git yet. Once this folder is in `main`, in the project's settings on Vercel:

1. Git: connect `atom63/evertake`, with `main` as the production branch.
2. Build and Deployment: set Root Directory to `site`, and keep "Include files outside the root directory in the Build
   Step" on. The build copies `../.github/readme`.
3. Leave the build settings alone: `vercel.json` has them.

After that, a merge that touches `site/` or `.github/readme/` deploys, and other merges are skipped.

**Don't remove `/readme/`.** The README on npm loads its pictures from `evertake.atom63.io/readme/`. The build copies them
from `.github/readme/`, so keep that folder and its file names.

Files in `/a/` and `/v/` are cached for a day. Give a picture or clip a new name if a change has to show at once.

## At launch

1. Make the repository public. The GitHub links on the page work from then on.
2. Remove the `X-Robots-Tag` header from `vercel.json`, so that search engines may list the site.
3. Deploy, then run `node check.mjs https://evertake.atom63.io/` and open the GitHub links.
4. Paste the address into X, Slack and iMessage and look at the preview each one draws.
5. Submit `https://evertake.atom63.io/sitemap.xml` in Google Search Console. This needs the owner's sign-in.
6. Point `homepage` in the root `package.json` to the site, with the next npm release.

## Still open

- Try it on a real iPhone and in Safari on a Mac. It passed in Chromium, in Firefox 162 and in WebKitGTK 2.52, which has
  Safari's engine but not its video player, touch or toolbars. On the phone: videos start by themselves, or wait for a tap
  in Low Power Mode; the dial and the arm follow a finger without scrolling the page; the first screen fits with the
  address bar shown and hidden.
- Create the `site-media` release, as above. Claude's cloud sessions aren't allowed to create releases.
- The page has no analytics.

## Licences

`public/a/archivo.woff2` is Archivo, under the SIL Open Font License (`public/a/archivo.OFL.txt`). The clips' apps use the
typefaces in `../fonts`. Everything else was made for evertake.
