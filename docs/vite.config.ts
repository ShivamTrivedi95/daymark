import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// The guide uses the built package, not Daymark's source, so its examples prove what people will install.
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  publicDir: false,
  plugins: [react()],
  resolve: { alias: { 'daymark-week': resolve(import.meta.dirname, '../packages/week/dist') } },
  build: { outDir: resolve(import.meta.dirname, '../dist/docs'), emptyOutDir: true },
})
