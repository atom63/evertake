---
'evertake': patch
---

Pages in an `<iframe>` of the page's own origin move with its clock: their animations no longer stand still, and their timers keep the video's time. Remove any workaround that calls an iframe's `__demoClock.advance()` yourself, or it runs at twice the speed.
