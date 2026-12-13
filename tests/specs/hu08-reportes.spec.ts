import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { PAC_B, PAC_C } from '../data/masters.ts';

test(...tc('TC-149'), async ({ api, login, reports }) => {
  await api.confirmed({ time: '10:00' }, { operation: 'R1', amount: '150.00' });
  await api.confirmed({ time: '11:00' }, { operation: 'R2', amount: '150.00' });
  await api.confirmed({ time: '12:00' }, { operation: 'R3', amount: '200.00' });
  await api.clock('2026-12-20 10:00:00');
  await login.loginAs('sup1');
  const started = Date.now();
  expect((await reports.query('Citas Confirmadas')).status).toBe(200);
  await expect(reports.rows).toHaveCount(3);
  await expect(reports.totals).toContainText('Cantidad: 3');
  await expect(reports.totals).toContainText('Suma de montos (PEN): 500.00');
  expect(Date.now() - started).toBeLessThan(10_000);
});

test(...tc('TC-150'), async ({ api, login, reports }) => {
  const appointment = await api.confirmed();
  await api.cancel(appointment.id, { reason: 'Indisponibilidad Paciente' });
  await login.loginAs('sup1');
  await reports.query('Citas Confirmadas');
  await expect(reports.rows).toHaveCount(0);
  await expect(reports.totals).toContainText('Cantidad: 0');
});

test(...tc('TC-151'), async ({ api, login, reports }) => {
  const reasons = [
    { reason: 'Indisponibilidad Paciente' }, { reason: 'Indisponibilidad Paciente' },
    { reason: 'Otro', detail: 'Viajó fuera del país' }, { reason: 'Reprogramación de Cita', date: '2026-12-22', time: '11:00' },
  ];
  for (const [i, data] of reasons.entries()) {
    const appointment = await api.book({ time: `${10 + i}:00` });
    expect((await api.cancel(appointment.id, data)).status).toBe(200);
  }
  await login.loginAs('sup1');
  await reports.query('Citas Canceladas');
  await expect(reports.rows).toHaveCount(4);
  for (const text of ['Viajó fuera del país', 'Reprogramada', 'Liberada', 'Sin devolución de dinero'])
    await expect(reports.rows.filter({ hasText: text }).first()).toBeVisible();
  await expect(reports.ranking.first()).toHaveText('Indisponibilidad Paciente: 2');
});

test(...tc('TC-152'), async ({ api, login, reports }) => {
  await api.clock('2026-11-20 10:00:00');
  const appointment = await api.book({ date: '2026-11-30' });
  await api.clock('2026-12-02 10:00:00');
  await api.cancel(appointment.id, { reason: 'Indisponibilidad Paciente' });
  await login.loginAs('sup1');
  await reports.query('Citas Canceladas', { from: '2026-11-01', to: '2026-11-30' });
  await expect(reports.rows).toHaveCount(1);
  await reports.query('Citas Canceladas', { from: '2026-12-01', to: '2026-12-31' });
  await expect(reports.rows).toHaveCount(0);
});

test(...tc('TC-153'), async ({ api, login, reports }) => {
  await api.clock('2026-12-10 10:00:00');
  await api.duplicated();
  await api.clock('2026-12-11 10:00:00');
  await login.loginAs('sup1');
  await reports.query('Citas Canceladas');
  await expect(reports.rows).toHaveCount(1);
  for (const text of ['Duplicidad', 'Liberada', 'Sin devolución de dinero']) await expect(reports.rows).toContainText(text);
  await expect(reports.ranking).toHaveText(['Duplicidad: 1']);
});

test(...tc('TC-154'), async ({ api, login, reports }) => {
  const plin = { entity: 'Plin', operation: '111' };
  const bcp = { entity: 'BCP', operation: '222' };
  await api.clock('2026-12-09 10:00:00');
  await api.confirmed({ date: '2026-12-17' }, plin);
  await api.confirmed({ date: '2026-12-18' }, bcp);
  const incident = async (date: string, payment: typeof plin) => {
    const appointment = await api.book({ patient: PAC_B, date });
    expect((await api.pay(appointment.id, payment)).status).toBe(202);
    return appointment;
  };
  await api.approve((await incident('2026-12-21', plin)).id);
  await api.reject((await incident('2026-12-22', plin)).id, 'Voucher ya utilizado');
  await incident('2026-12-23', plin); // queda para la cancelación automática
  await incident('2026-12-24', bcp);
  await api.clock('2026-12-10 10:00:00');
  await api.runJob();
  const last = await api.book({ patient: PAC_C, date: '2026-12-28' });
  await api.pay(last.id, plin);
  await login.loginAs('sup1');
  const res = await reports.query('Incidencias por Duplicidad', { from: '2026-12-01', to: '2026-12-31', entity: 'Plin' });
  expect(res.body.columns).toEqual(['Fecha', 'Entidad', 'N° de operación', 'Cita original', 'Cita duplicada', 'Estado', 'Supervisor', 'Sustento']);
  await expect(reports.rows).toHaveCount(4);
  for (const row of res.body.rows) expect(row[1]).toBe('Plin');
  expect(res.body.rows.map((r: string[]) => r[5]).sort()).toEqual(['Aprobado', 'Cancelada automática', 'Pendiente', 'Rechazado']);
});

for (const [id, from, to, status, code] of [
  ['TC-155', '2026-01-01', '2026-12-31', 200, undefined],
  ['TC-156', '2026-01-01', '2027-01-01', 422, 'REP-01'],
  ['TC-157', '2026-12-10', '2026-12-09', 422, 'REP-02'],
] as const) {
  test(...tc(id), async ({ login, reports }) => {
    await login.loginAs('sup1');
    expectRes(await reports.query('Citas Confirmadas', { from, to }), status, code);
    if (code) await reports.expectAlert(code);
  });
}

test(...tc('TC-158'), async ({ api }) => {
  expectRes(await api.call('GET', '/api/reports/confirmed', undefined, 'rec1'), 403, 'AUTH-01');
});

test(...tc('TC-159'), async ({ api, login, reports }) => {
  await api.bulk(5000);
  await login.loginAs('sup1');
  const started = Date.now();
  await reports.query('Citas Confirmadas', { from: '2026-01-01', to: '2026-12-31' });
  await expect(reports.totals).toContainText('Cantidad: 5000');
  await expect(reports.totals).toContainText('750000.00');
  expect(Date.now() - started).toBeLessThan(10_000);
});
