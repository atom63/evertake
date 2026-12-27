import { defineConfig } from '../../src/index.ts' // in your project: from 'evertake'
import { scenes } from './demo/scenes.ts'
import { start } from './server.mjs'

export default defineConfig({
  scenes,
  // Its own copy of the app on a free port, with its own data. For an app with a dev command:
  //   server: () => serve('npm run dev', 'http://localhost:3000')
  server: () => start(),
  look: { name: 'daylight', accent: '#d9400f' },
  context: { colorScheme: 'light' },
  sceneFiles: ['demo/scenes.ts'],
})
