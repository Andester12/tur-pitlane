import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The TI checklist is team-specific: use the git-ignored local copy when present, else the example.
const local = fileURLToPath(new URL('./src/data/tiChecklist.local.js', import.meta.url))
const example = fileURLToPath(new URL('./src/data/tiChecklist.example.js', import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@ti-checklist': existsSync(local) ? local : example },
  },
})
