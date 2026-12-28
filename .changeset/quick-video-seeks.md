---
'evertake': patch
---

Pages with videos film faster. Each frame seeks in every playing video, and a seek decodes everything since the last keyframe, 0.3 s a frame and more in a video encoded for the web. The page now gets a lossless copy of each video in which every picture is a keyframe, so it shows the same pixels. Long videos, live streams and videos with transparency play from the original, as before.

`context: { deviceScaleFactor: 1 }` now counts: a heavy WebGL page then draws a quarter of the pixels, for a softer canvas.
