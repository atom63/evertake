---
'evertake': minor
---

Sounds on the page's actions. The page asks for one where something happens, `window.evertake?.sound('thunk')`, or a scene
does, `await d.sound('thunk')`, with an optional `volume`, `delay` and `pitch`. Its first peak lands on the frame that shows the
action. `whoosh`, `thunk`, `metal`, `rattle` and `boot` are built in; `sounds: { snap: 'snap.wav' }` in the config adds
your own. They are mixed with the click sound into one track, turned down where they would clip. A wrong name fails the
scene. Videos without sounds are unchanged.

With `clock: 'slowmo'`, the picture no longer falls behind the sound where a page is captured more than a thousand times a
second of video. A click that leaves the page no longer stops such a recording for minutes.
