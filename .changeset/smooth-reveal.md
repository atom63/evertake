---
'evertake': patch
---

Scrolling to a target no longer judders or shows a strip at the top of the window. `reveal()` (and the `hover`, `click`, `type` and `drag` that use it) sent each scroll as six quick wheels and a pause, so the page jumped 240 px at a time; it now eases in and out with a little wheel each frame. On the stepped clock Chromium also kept scrolling after the frame had read the page's offset, so the screenshot was taken above the page and the ground showed through at the window's top edge: wheels there now land in one go (`--disable-smooth-scrolling`) and each frame waits for the scroll before it is filmed.
