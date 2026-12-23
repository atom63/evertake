---
'evertake': minor
---

Camera movement styles. `movement` in the config (or on a scene, or `--movement`) picks how the camera moves: `steady`
(default), `glide`, `snap`, `follow` or `still`; `evertake movements` lists them, and `movements` takes your own. Each
sets the curve, the length, how close the shots get, how long the camera stays and the room around a target.

Scenes name their shots: `focus(target)` is `close`, `frame(parts)` is `medium`, and either takes `'medium'`, `'close'` or
`'detail'`. A target too big for its shot gets a wider one, so it is never cut off. `frame(parts)` with no options used
to zoom in as far as 2.4; it now stops at the style's `medium`. A press now waits for the camera to land. The default
curve is a stronger ease-in-out (`EASE_IN_OUT_STRONG`), for camera, cursor and comparisons.

A zoom by hand (`focus(target, 1.7)`, `frame(parts, { pad, max })`) still works, but `verifyMotion` now flags it: name the
shot, or put the numbers in `movements`. `verifyMotion` accepts any curve that starts and lands at rest, not only
symmetric ones.
