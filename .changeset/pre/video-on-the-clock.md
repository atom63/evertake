---
'evertake': patch
---

Videos on the page are filmed frame by frame, like everything else on it. They used to play on in real time while the page's clock stood still, so they ran too fast or jumped, and four times too fast with `clock: 'slowmo'`. This covers autoplaying and looping videos, ones the page scrubs, and ones drawn on a canvas or a WebGL texture. `serveFolder()` now answers range requests, which a browser needs to seek in a video.

WebGL pages now also film without a GPU with older versions of Playwright. For a heavy one, the new `gpu: true` in the config draws it with the GPU.
