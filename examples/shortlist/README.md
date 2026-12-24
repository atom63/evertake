# Shortlist

A small feedback board, as an example of recording a real product with evertake: a login, seed data, a list, a form, a
roadmap with cards to drag, and ⌘K. The app has no dependencies: Node serves plain HTML, CSS and JavaScript.

```bash
node server.mjs                                  # http://localhost:4300, and the test user to sign in with
pnpm -C ../.. install && pnpm -C ../.. build     # once
node ../../bin/evertake.mjs --preview            # records demos/preview/*.mp4
```

| File | |
| --- | --- |
| `demo/scenes.ts` | the scenes: add a request, drag it to shipped, work without the mouse; and two before and after comparisons |
| `demo.config.ts` | starts the app and sets the look |
| `seed.mjs` | the demo account's data, with times counted back from now |
| `server.mjs`, `public/` | the app |

`signedIn()` in `demo/scenes.ts` is the part to copy: it signs in and resets the data before each scene, off film.
[SOP.md](../../SOP.md#an-app-with-a-login-and-data) explains it, and what to do when your login is Google or a magic link.

Everyone in it is made up.
