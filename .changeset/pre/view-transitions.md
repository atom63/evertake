---
'evertake': patch
---

View transitions (`document.startViewTransition()`) can be filmed on the stepped clock, with `viewTransitions: true` in the config. Without it a scene that starts one fails at once and says so, instead of hanging for minutes.
