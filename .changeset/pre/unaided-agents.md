---
'evertake': patch
---

Fixes found by letting agents record apps they had never seen:

- A canvas is as sharp in a final as the rest of the page: the pixel ratio no longer drops to 1 when filming starts.
- `click`, `hover` and `dragTo` don't wheel a target that is already in view on a page that can't scroll, so whiteboards
  and maps no longer pan under the cursor.
- A scene can go from page to page: the new page's clock is stepped from its first moment, and a screenshot lost while
  the page changes is taken again. `focus()` and `frame()` wait for their targets.
- `select()` takes a native `<select>` and shows its list.
- `serve(command)` finds the address by itself, `serveFolder('.')` serves plain files, and `init` uses both.
- A Chromium already in `PLAYWRIGHT_BROWSERS_PATH` is used when Playwright's own can't be downloaded.
- A web font that did not load is named after the recording, and an error prints its message without a stack trace
  (`DEMO_DEBUG=1` shows it).
- `evertake sheet` has a tile every half second and no empty rows.
- The agent skill says which look, format, camera and cursor suit which video, and what to check in a preview.
