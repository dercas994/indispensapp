import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' fa funzionare i percorsi sia su GitHub Pages sia dentro l'APK
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist' },
})
