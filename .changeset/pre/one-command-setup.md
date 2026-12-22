---
'evertake': minor
---

`evertake init` now sets a project up in one command: it adds evertake and playwright with the project's package manager, writes a `demo.config.ts` that starts the app (Vite in process, or Next.js, Nuxt, Astro, Angular and any `dev` script through the new `serve()` helper), adds a `demo` script and `demos/` to `.gitignore`, and downloads Chromium. `evertake doctor` checks Node, ffmpeg (with libx264), Playwright, Chromium and the config, with the fix for each. The first recording on a new machine downloads Chromium if it is missing.
