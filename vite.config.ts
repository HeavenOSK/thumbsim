import { defineConfig } from 'vite'
import { installLive } from './cli/live.mjs'
import { installBridge } from './cli/bridge.mjs'

export default defineConfig({
  plugins: [
    {
      name: 'thumbsim-live',
      configureServer: (server) => installLive(server),
      configurePreviewServer: (server) => installLive(server),
    },
    { name: 'thumbsim-codex', configureServer: installBridge, configurePreviewServer: installBridge },
  ],
  server: { host: '127.0.0.1', cors: false },
  preview: { host: '127.0.0.1', cors: false },
  build: {
    license: { fileName: 'licenses.md' },
    // Three, React, icons and the editor travel together in the offline HTML.
    chunkSizeWarningLimit: 950,
  },
})
