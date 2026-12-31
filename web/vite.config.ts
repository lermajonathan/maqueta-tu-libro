import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { themeInitScript } from '@kafka-ds/react'

const THEME_KEY = 'maqueta-theme'

/** The theme is decided before the first paint. It is a file, not a script inside the page, because the server forbids those. */
const themeFile = (): Plugin => ({
  name: 'theme-file',
  configureServer: (server) => void server.middlewares.use('/theme.js', (_, answer) => answer.setHeader('Content-Type', 'text/javascript').end(themeInitScript(THEME_KEY))),
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'theme.js', source: themeInitScript(THEME_KEY) }) },
  transformIndexHtml: () => [{ tag: 'script', attrs: { src: '/theme.js' }, injectTo: 'head-prepend' }],
})

export default defineConfig({
  plugins: [react(), themeFile()],
  define: { THEME_KEY: JSON.stringify(THEME_KEY) },
  build: { outDir: resolve(import.meta.dirname, '../src/maqueta_tu_libro/web'), emptyOutDir: true, assetsInlineLimit: 0 },
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], setupFiles: ['tests/setup.ts'], css: false },
})
