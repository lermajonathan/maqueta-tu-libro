// The whole trip in a real browser, with the real engine. Build the screens first: pnpm build
import { defineConfig } from '@playwright/test'

const PORT = 8123
export default defineConfig({
  testDir: 'tests/browser',
  outputDir: '../salida/browser',
  timeout: 60_000,
  workers: 1, // the server makes two books at a time
  use: { baseURL: `http://127.0.0.1:${PORT}`, locale: 'es-CO', launchOptions: { executablePath: process.env.CHROMIUM } },
  projects: [{ name: 'wide', use: { viewport: { width: 1280, height: 900 } } }, { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } }],
  webServer: { command: `${process.env.PYTHON ?? 'python'} -m maqueta_tu_libro.server`, env: { PORT: String(PORT) }, url: `http://127.0.0.1:${PORT}/health`, cwd: '..' },
})
