---
'evertake': minor
---

Two looks, and what a look can build on.

- `block`: a graphite block on light grey, numbered captions and a red mark that crosses a ruler over the whole video.
- `glass`: the page edge to edge on black with one line under it, for a video inside a dark page or a device.
- Archivo ships with the package.
- `look: { name: 'block', number: 3 }` shows that number in place of the captions' own.
- For your own looks: `list: 'stack'` sets the captions in one place, `--time` runs 0 to 1 over the whole video, each
  caption has its number in `data-n`, `.captions[data-single]` marks a video with one caption, `outset` keeps a
  comparison's labels clear of a frame drawn round the window, and `cursor` can be a function of the accent.
