import { defineConfig, serve } from 'evertake'
import { scenes } from './demo/scenes'

export default defineConfig({
  scenes,
  // The app to record, started once per run. Or a URL that is already running: server: 'http://localhost:3000'
  server: () => serve('pnpm dev'), // records the first local URL it prints
  // The finished look: 'aura' (default), 'poster', 'blueprint', 'steps', 'night', 'block' or 'glass', in your brand colour.
  //   look: { name: 'aura', accent: '#5b5bd6' },
  // How the camera moves: 'steady' (default), 'glide', 'snap', 'follow' or 'still'.
  //   movement: 'glide',
  // The token your UI animates with, over the movement's curve and length, so videos and product move alike:
  //   motion: MOTION.camera,   // { ease: CurveToken, seconds: number }
  // Scanned by verifyMotion for zooms and camera timing by hand:
  sceneFiles: ['demo/scenes.ts'],
})
