import { test as base, expect, type TestDetails } from '@playwright/test';
import { Api, type Res } from './api.ts';
import { LoginPage } from '../pages/LoginPage.ts';
import { PatientPage } from '../pages/PatientPage.ts';
import { AgendaPage } from '../pages/AgendaPage.ts';
import { SupervisorPage } from '../pages/SupervisorPage.ts';
import { ReportsPage } from '../pages/ReportsPage.ts';
import { CatalogPage } from '../pages/CatalogPage.ts';
import cases from '../data/cases.json' with { type: 'json' };

type Fixtures = {
  api: Api; login: LoginPage; patients: PatientPage; agenda: AgendaPage;
  supervisor: SupervisorPage; reports: ReportsPage; catalog: CatalogPage;
};

export const test = base.extend<Fixtures>({
  // Cada caso parte de una base limpia y del reloj 2026-12-09 10:00 (independencia entre casos).
  api: [async ({ request }, use) => {
    const api = new Api(request);
    await api.reset();
    await use(api);
  }, { auto: true }],
  login: async ({ page }, use) => use(new LoginPage(page)),
  patients: async ({ page }, use) => use(new PatientPage(page)),
  agenda: async ({ page }, use) => use(new AgendaPage(page)),
  supervisor: async ({ page }, use) => use(new SupervisorPage(page)),
  reports: async ({ page }, use) => use(new ReportsPage(page)),
  catalog: async ({ page }, use) => use(new CatalogPage(page)),
});

/**
 * Título y etiquetas de un caso de la matriz (tests/data/cases.json).
 * Uso: test(...tc('TC-001'), async (...) => {}) para que el reporte apunte al spec correcto.
 */
export function tc(id: keyof typeof cases): [string, TestDetails] {
  const c = cases[id];
  return [`${id} ${c.title}`, {
    tag: [`@${c.priority}`, `@HU-${c.hu}`],
    annotation: [{ type: 'Trazabilidad', description: c.trace }, { type: 'Resultado esperado', description: c.expected }],
  }];
}

export function expectRes(res: Res, status: number, code?: string) {
  expect({ status: res.status, code: res.body.code }).toEqual({ status, code });
}

export { expect };
