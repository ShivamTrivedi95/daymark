import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { firstLoad } from './build/chunks.ts'
import { offline } from './build/pwa.ts'

// Relative base: the build works on any GitHub Pages path.
export default defineConfig({
  base: './',
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss(), offline(['manifest.webmanifest', 'favicon.svg', 'icons/192.png'])],
  worker: { format: 'es' },
  build: { rolldownOptions: { output: { codeSplitting: { groups: firstLoad } } } },
})
