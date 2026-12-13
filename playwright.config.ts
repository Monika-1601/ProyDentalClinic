import { defineConfig } from '@playwright/test';

const PORT = 3100;
// Las ejecuciones a demanda usan su propia carpeta y no pisan el reporte de la suite completa.
const OUT = process.env.REPORT_DIR ?? 'reportes/completa';

export default defineConfig({
  testDir: './tests/specs',
  // Un solo worker: todas las pruebas comparten un servidor en memoria que se reinicia en cada caso.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  outputDir: `${OUT}/evidencias`,
  reporter: [
    ['list'],
    ['html', { outputFolder: `${OUT}/html`, open: 'never' }],
    ['json', { outputFile: `${OUT}/resultados.json` }],
  ],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Usa el navegador instalado; con BROWSER_CHANNEL=msedge se cambia a Edge.
    channel: process.env.BROWSER_CHANNEL ?? 'chrome',
    timezoneId: 'America/Lima',
    locale: 'es-PE',
    screenshot: 'on',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  webServer: {
    command: 'node src/server.ts',
    url: `http://127.0.0.1:${PORT}`,
    env: { TEST_MODE: '1', PORT: String(PORT) },
    reuseExistingServer: false,
  },
});
