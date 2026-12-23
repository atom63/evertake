---
'evertake': minor
---

Optional click sound. `--click-sound`, or `clickSound: true` in the config, plays a click on every mouse press, its
first peak on the frame that shows the press. `clickSound: 'click.wav'` or `{ file, volume }` uses your own sound;
the silence it opens with is cut. The built-in click is computed, so the package ships no audio file. Off by default:
videos then have no audio track, as before.
