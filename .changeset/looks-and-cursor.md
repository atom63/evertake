---
'evertake': minor
---

Looks and cursors. A video is now set in a look: `aura` (the new default), `poster`, `blueprint`, `steps` or `night`,
each with its own ground, window, caption type and motion, in 16:9, 1:1 (`--style square`, new) and 9:16. Choose with
`look: { name, accent }` or `--look` and `--accent`; the palette is built from your brand colour. Write your own with
`looks`. The page is sized to fill the look's window, so a default video is now 1920 × 1080, and the page about
1400 × 790 in place of 1440 × 900.

Comparisons are set in the look too, side by side or stacked, in all three formats; a scene that sets `stage`, or a project
that sets `frame`, keeps the plain stage.

The old frames stay as the plain choice: a project that sets `frame` records as before; one that sets neither gets
`aura`, and `frame: 'studio'` brings its old video back.

The cursor has a `style` (`arrow`, `system`, `dot`, `touch`), a `size` (`small`, `medium`, `large` or a number), a `name`,
an `avatar` and a `click` effect (`ring`,
`ripple`, `ink`, `none`). `cursorColor` and `cursorLabel` still work in the config; `Director` and `Director.prepare`
take one `pointer` in place of the two.
