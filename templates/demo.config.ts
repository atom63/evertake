import { defineConfig } from 'evertake'
import { scenes } from './demo/scenes'

export default defineConfig({
  scenes,
  // The app to record. Either a URL that is already running …
  //   server: 'http://localhost:5173',
  // … or start it here, once per run (Vite shown; any server that returns a URL works):
  async server() {
    const { createServer } = await import('vite')
    const vite = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
    await vite.listen()
    const url = vite.resolvedUrls?.local[0]
    if (!url) throw new Error('could not start the dev server')
    return { url, close: () => vite.close() }
  },
  // The one camera move. Pass the token your UI animates with, so videos and product share one curve:
  //   motion: MOTION.camera,   // { ease: CurveToken, seconds: number }
  // Scanned by verifyMotion for per-call camera timing:
  sceneFiles: ['demo/scenes.ts'],
})
