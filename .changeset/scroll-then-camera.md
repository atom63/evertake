---
'evertake': patch
---

The page no longer scrolls while the camera moves, which made the zoom and the position look out of step. `focus()` and `frame()` scroll a target that is out of view in first, a scroll, a press and a key wait for the camera to land, and a camera move waits for a scroll the page does by itself, such as a smooth one after a click. What still overlaps is reported with its time.
