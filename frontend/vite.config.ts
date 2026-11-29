import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The '' prefix loads all keys. The values stay in this config and are not sent to the browser.
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.BACKEND_URL || 'http://localhost:8080'

  return {
    plugins: [react()],
    server: {
      port: Number(env.FRONTEND_PORT) || 5173,
      strictPort: true,
      // Forward API calls to the Spring backend so the browser sees one origin
      proxy: {
        '/api': backend,
        '/auth': backend,
      },
    },
  }
})
