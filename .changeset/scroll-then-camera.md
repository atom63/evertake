---
'evertake': patch
---

`focus()` and `frame()` scroll a target that is out of view in before the camera moves, and no scroll starts while the camera is moving. The two ran on top of each other, each on its own curve and length, so the zoom and the position looked out of step.
