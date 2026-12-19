---
'evertake': minor
---

Film frame by frame. The page's clock now stands still while filming and moves on one frame (1 / fps) per
screenshot: timers, animation frames, `Date`, `performance.now()`, CSS transitions and Web Animations all follow
it. Every frame of the video is a new moment (no repeated frames in motion, however slow the screenshot), and the
same script films the same frames on every run. The cursor moves at sub-pixel positions and the text caret no
longer blinks. `Director.until()` waits on the page while filming. `clock: 'slowmo'` keeps the old engine.

Fix: the encode no longer rounds frame times to 1/25 s. ffmpeg read each captured still on a 25 fps clock, so
at most 25 distinct page frames a second reached the 60 fps video, in either engine.

Launch the full Chromium in new headless mode with GPU rasterization and GPU 2D canvas off. On an M4 Mac mini
the headless shell hung on its first screenshot, GPU rasterization drew the same still page two ways at a 2.4x
scale, and a GPU canvas was sometimes caught half drawn. Caption cards wait two frames before their screenshot.
