import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { importer } from './server/import'
import { assistant } from './server/assistant'

export default defineConfig(({ command, mode }) => ({
  plugins: mode === 'demo' ? [react()] : [react(), importer(), assistant()],
  publicDir: command === 'build' ? false : 'public',
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  build: {
    rollupOptions: {
      output: {
        // Keep Three's math/geometry and WebGL renderer independently cacheable.
        manualChunks(id) {
          if (id.includes('/three/build/three.core.')) return 'three-core'
          if (id.includes('/three/build/three.module.')) return 'three-renderer'
          if (id.includes('/@react-three/fiber/')) return 'fiber'
        },
      },
    },
  },
}))
