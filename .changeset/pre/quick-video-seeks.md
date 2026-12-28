---
'evertake': patch
---

Pages with videos film faster. Each frame seeks in every playing video, and a seek decodes everything since the last keyframe, 0.3 s a frame and more in a video encoded for the web. The page now gets a lossless copy of most videos in which every picture is a keyframe, so it shows the same pixels. Long videos, live streams and unusual kinds (10 bits, transparent, turned, HEVC, an uneven frame rate) play from the original, as before. So does every video with `gpu: true`.

The new `pixelRatio: 1` in the config films a heavy WebGL page faster: it then draws a quarter of the pixels, for a softer canvas.
