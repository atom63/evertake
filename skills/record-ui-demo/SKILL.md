---
name: record-ui-demo
description: Record or update a scripted UI demo video (fake cursor, camera push-ins, MP4) of this project's web UI with evertake, including before/after comparison videos. Use when asked for a demo, 录屏, screen recording, showcase or before/after (对比) video, or after a recorded feature's UI changes.
---

# Record a UI demo video

The recorder is the `evertake` package. Read its SOP first:
`node_modules/evertake/SOP.md` (rules, Director API, troubleshooting). This project's scenes are
in the file `demo.config.ts` imports (usually `demo/scenes.ts`).

## Steps

0. **Check the machine** once: `npx evertake doctor`. It names anything missing and the command that fixes it.
   Where a browser is already installed (a cloud container), point `CHROMIUM_PATH` at it instead of downloading.
1. **Pick the scene.** `npx evertake --list`. If the feature has no scene, add one: cause then effect,
   one idea per beat, 12–20 s, one video per feature, no compilation. Every camera move is the one standard
   move: `focus(target)`, `frame(parts)` or `wide()`. Name the shot (`'medium'`, `'close'`, `'detail'`) when the default
   doesn't suit; never pass a zoom, duration or curve. End on motion
   you can see at phone size (drag the structural setting end to end, then play).
   Drag things with `d.dragTo(source, target)`, bring files in with `d.dropFiles(target, 'path')` and press shortcuts
   with `d.key('Meta+K')`, which shows them on screen; don't script these with `page.mouse` or `page.keyboard`.
   An app with a login: sign in and reset the seed data in `setup`, never on film (SOP "An app with a login and data").
   Ask for a test user if there is none; don't record the user's own account or production.
2. **Preview.** `npx evertake --preview <scene>`. Then `npx evertake sheet demos/preview/<scene>.mp4` and look at the sheet,
   plus one full frame mid-drag. Check: control and cursor in shot, the picture visibly changes, no frozen wait,
   each camera move goes straight and settles, the end moves, 12–20 s.
3. **Final.** `npx evertake <scene>` (no args for all; run a full set in the background).
   Caption each beat with `d.caption()` (a comparison: the scene's `captions`), one short line; the user
   writes or approves the words. When a line is about one thing on screen, point at it with
   `d.annotate(target, text)` instead (SOP "Annotations"). Fix any "needs … s to read" warning by holding longer or cutting words.
   Spec style only when asked for an annotated / captioned / "what each setting does" cut: add
   `styles.spec` to the scene (SOP section 4) and record with `--style spec`.
   Comparison (before / after, side by side) when asked to show a fix or a tip against the old behaviour:
   a comparison scene with `before` and `after` setups and one `run` (SOP section 5); `mode: 'sequential'`
   for a fix, `'together'` for a tip.
   A 9:16 cut for social posts: `--style vertical` (the same `run` on a phone-width page; check the page
   lays out at 430 px). A GIF for a README or an issue: add `--gif`.
   **Look.** `npx evertake looks` lists them. `aura` (default) suits any product; `poster` a short launch clip with a
   few strong words; `blueprint` a design or CSS detail with values in the caption's second line; `steps` a flow of
   three or more captioned beats; `night` a dark UI (set `context: { colorScheme: 'dark' }`). Set `look: { name, accent }`
   in the config with the product's own brand colour as `accent`: read it from its CSS, don't guess. Record two looks as
   previews and let the user choose when they haven't. `--style square` and `--style vertical` give 1:1 and 9:16.
   `cursor: 'touch'` for a touch UI, `size: 'large'` in `cursor` for a small embed or a phone. `--frame browser` is a plain window with an address bar, `--frame none` the bare page. Videos are silent; add `--click-sound` only when the user wants clicks heard.
   **Camera.** `npx evertake movements` lists the styles. `steady` (default) suits any product; `glide` a calm, premium
   feel; `snap` a short social clip; `follow` a form or panel with many steps; `still` a dense page. Set `movement` in the
   config, or on one scene.
   Keep the user's `look`, `movement`, `cursor` and `frame` settings unless they ask for another.
4. **Deliver.** `--publish <dir>` copies MP4s, GIFs and covers out. Send each video on its own. Videos are
   gitignored; commit only scene and config changes. Keep the motion check (`verifyMotion`) green. If the
   project has `.github/workflows/demos.yml`, every pull request re-records the scenes and comments the
   changed ones side by side, so a scene change shows up in review without anyone attaching a video.

## Don'ts

- Don't use Playwright `recordVideo` or the CDP screencast: both give CSS-pixel frames, so a push-in goes
  soft. The recorder renders each frame at the scale its shot needs.
- Don't enlarge the viewport and zoom the page back with CSS to make push-ins sharp: the recorder already
  renders push-ins at their zoom.
- Don't give a camera move, the cursor or any concurrent motion its own duration or curve: they read the
  movement style (`movement`, `motion` in `demo.config.ts`). Change the style, not a call site.
- Don't zoom the page with CSS for a push-in; use `focus()` (rendered by ffmpeg, so hit-testing stays right).
- Don't pad with `waitForTimeout` inside `run`: use `hold()`, the only pause kept in the video.
- Don't edit the recorder inside a project. Open an issue on evertake (github.com/atom63/evertake) and bump the dependency when it ships.
