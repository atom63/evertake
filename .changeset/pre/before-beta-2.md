---
'evertake': patch
---

Fixes from a review before the release.

- Spec marks and the wheel wait for a held caption, like every other beat; marks came up during the caption before theirs.
- An app with a strict Content-Security-Policy no longer strips the styles of the cursor, the click ring and the notes.
- A caption too long for `aura` (16:9 and 1:1) or `night` (16:9) is set smaller or refused, not cut off after two lines.
- A failure while a scene is encoded ends that scene, not the whole run.
