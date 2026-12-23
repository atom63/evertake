---
'evertake': minor
---

Drag anything, drop files and show shortcuts. `d.dragTo(source, target)` moves a card, a list row or a canvas node, with
native drag and drop or pointer events; a native drag now shows the dragged element under the cursor, also when a scene
drives `page.mouse` itself. `d.dropFiles(target, files)` drags real files in from the side of the shot. The cursor now
stays in the shot while the camera moves. `d.key('Meta+K')`
presses a shortcut and shows it as keycaps over the video. `d.type(field, text, { click: false })` types into a field that
is already focused.
