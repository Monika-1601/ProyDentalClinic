import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { readXlsx, readPdf } from '../support/files.ts';
import { patient } from '../data/masters.ts';
import type { Api } from '../support/api.ts';

const DECEMBER = { from: '2026-12-01', to: '2026-12-31' };
const cancelled = async (api: Api, data: object, time = '10:00', who = {}) => {
  const appointment = await api.book({ time, ...who });
  expect((await api.cancel(appointment.id, { reason: 'Indisponibilidad Paciente', ...data })).status).toBe(200);
};

test(...tc('TC-160'), async ({ api, login, reports }) => {
  for (let i = 0; i < 4; i++) await cancelled(api, {}, `${10 + i}:00`);
  await login.loginAs('sup1');
  let started = Date.now();
  const { rows } = await readXlsx(await reports.export('Citas Canceladas', 'Excel', DECEMBER));
  expect(Date.now() - started).toBeLessThan(10_000);
  started = Date.now();
  const pdf = readPdf(await reports.export('Citas Canceladas', 'PDF', DECEMBER));
  expect(Date.now() - started).toBeLessThan(10_000);
  expect(rows.filter((r) => r[0].startsWith('C-'))).toHaveLength(4);
  expect(rows).toContainEqual(['Cantidad', '4']);
  for (const text of ['2026-12-01 a 2026-12-31', 'Indisponibilidad Paciente', 'Sin devolución de dinero'])
    { expect(rows.flat().join(' ')).toContain(text); expect(pdf).toContain(text); }
  expect(pdf).toContain('Cantidad: 4');
});

test(...tc('TC-161'), async ({ api, login, reports }) => {
  const name = "María-José Ñuñez O'Connor";
  await cancelled(api, {}, '10:00', { patient: patient({ firstName: 'María-José', lastName: "Ñuñez O'Connor" }) });
  await login.loginAs('sup1');
  const { rows } = await readXlsx(await reports.export('Citas Canceladas', 'Excel', DECEMBER));
  expect(rows.flat()).toContain(name);
  expect(readPdf(await reports.export('Citas Canceladas', 'PDF', DECEMBER))).toContain(name);
});

test(...tc('TC-162'), async ({ api, login, reports }) => {
  const formula = '=HYPERLINK("http://x","clic")';
  await cancelled(api, { reason: 'Otro', detail: formula });
  await login.loginAs('sup1');
  const { cells } = await readXlsx(await reports.export('Citas Canceladas', 'Excel', DECEMBER));
  const cell = cells.find((c) => c.value === formula)!;
  expect(cell, 'la celda conserva el texto literal').toBeTruthy();
  expect(cell.formula).toBeFalsy();
});

test(...tc('TC-163'), async ({ login, reports }) => {
  const range = { from: '2026-02-01', to: '2026-02-28' };
  await login.loginAs('sup1');
  const { rows } = await readXlsx(await reports.export('Citas Canceladas', 'Excel', range));
  expect(rows.flat()).toEqual(expect.arrayContaining(['Paciente', 'Motivo', 'Sin registros para el período seleccionado']));
  expect(readPdf(await reports.export('Citas Canceladas', 'PDF', range))).toContain('Sin registros para el período seleccionado');
});

test(...tc('TC-164'), async ({ api }) => {
  for (const format of ['xlsx', 'pdf'])
    expectRes(await api.call('GET', `/api/reports/confirmed/export?format=${format}`, undefined, 'rec1'), 403, 'AUTH-01');
});

test(...tc('TC-165'), async ({ api, login, reports }) => {
  const year = { from: '2026-01-01', to: '2026-12-31' };
  await api.bulk(5000);
  await login.loginAs('sup1');
  let started = Date.now();
  const excel = await reports.export('Citas Confirmadas', 'Excel', year);
  expect(Date.now() - started).toBeLessThan(10_000);
  started = Date.now();
  const pdf = await reports.export('Citas Confirmadas', 'PDF', year);
  expect(Date.now() - started).toBeLessThan(10_000);
  expect((await readXlsx(excel)).rows.filter((r) => r[0].startsWith('C-'))).toHaveLength(5000);
  expect(readPdf(pdf).match(/^C-\d{4}/gm)).toHaveLength(5000);
});
