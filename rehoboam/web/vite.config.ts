import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// Build output lands inside the python package so `rehoboam-app --serve` mounts
// it as static files at /. No dev proxy in the shipped path: dev mode runs
// rehoboam-app on 8321 and opens it directly.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: fileURLToPath(new URL('../static', import.meta.url)),
    emptyOutDir: true,
  },
})
