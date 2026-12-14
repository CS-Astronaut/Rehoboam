import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// Build output lands inside the python package so `rehoboam-app --serve` mounts
// it as static files at /. The proxy below only applies to `vite dev`;
// it is what lets HMR work without serving the SPA from FastAPI.
const API_PORT = process.env.REHOBOAM_PORT ?? '8321'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: fileURLToPath(new URL('../static', import.meta.url)),
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${API_PORT}`,
        changeOrigin: true,
      },
    },
  },
})
