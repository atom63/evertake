---
'evertake': minor
---

Recording takes less than half the time.

- While the camera rests, only the part of the page in the shot is rendered, at its size in the video. A page at rest is
  not filmed again. Camera moves are cut on every core, and stills are decoded once.
- Comparisons and captions are laid out several times faster.
- Finals are encoded with x264 `fast` at CRF 17 instead of `slow` at CRF 18: the same measured quality in half the
  time, in a file about 17% larger.
- The scene starts with the page's CSS transitions finished, so the first frames no longer depend on how fast the page
  loaded.
- Runs of the same scenes in different styles or output folders can go side by side.
- The GitHub Action keeps the base branch's videos for a day, so the next push to a pull request records only its own.
