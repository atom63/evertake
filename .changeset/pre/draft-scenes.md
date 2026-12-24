---
'evertake': minor
---

`evertake --draft` checks a scene in about 10 seconds, before it is recorded.

- It plays the scene as the final will and films one frame in six. It prints each beat, writes a storyboard with the
  picture before and after each one, and lists what it measured to be wrong: a control cut off by the shot, a stretch
  where nothing moves, text too small for a phone, a page too narrow for its content, a video over 20 seconds.
- A caption or an annotation now stays up for as long as it takes to read. When the script moves on sooner, the next beat
  waits and the run says by how much; before, it was only a warning.
- The agent skill drafts until the scene is right and then records once.
- `focus()` takes a selector, as `frame()` does.
- `evertake sheet` works with an ffmpeg built without FreeType, such as Homebrew's.
