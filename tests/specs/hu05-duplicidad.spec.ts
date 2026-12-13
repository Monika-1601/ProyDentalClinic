import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { PAC_B, PAC_C, STATUS, type Payment } from '../data/masters.ts';

// [caso, pago original, pago nuevo, es duplicado]
const comparisons: [Parameters<typeof tc>[0], Payment, Payment, boolean][] = [
  ['TC-094', { entity: 'Plin', operation: '987654' }, { entity: 'Plin', operation: '987654' }, true],
  ['TC-095', { entity: 'BCP', operation: 'AB0012' }, { entity: 'BCP', operation: 'ab0012' }, true],
  ['TC-096', { entity: 'BCP', operation: '0012' }, { entity: 'BCP', operation: '12' }, false],
  ['TC-097', { entity: 'BCP', operation: 'AB0012' }, { entity: 'BBVA', operation: 'AB0012' }, false],
];
for (const [id, original, next, duplicated] of comparisons) {
  test(...tc(id), async ({ api, login, agenda }) => {
    await api.confirmed({}, original);
    const second = await api.book({ patient: PAC_B, date: '2026-12-16', time: '11:00' });
    await login.loginAs('rec1');
    await agenda.openDetail(second.id);
    const res = await agenda.pay(next);
    if (duplicated) {
      expectRes(res, 202, 'DUP-01');
      expect(res.body.message).toBe('El número de operación ya existe en el sistema. La cita requiere aprobación de un supervisor');
      await expect(agenda.status).toHaveText(STATUS.pending);
      expect((await api.table('incidents'))[0]).toMatchObject({ status: 'Pendiente', appointment_id: second.id });
      expect((await api.table('audit')).map((a) => a.action)).toContain('DUPLICIDAD_DETECTADA');
      // El horario sigue bloqueado.
      const clash = await api.call('POST', '/api/appointments', api.bookingData({ patient: PAC_B, date: '2026-12-16', time: '11:00', roomId: 'C2' }));
      expect(clash.body.code).toBe('HOR-01');
    } else {
      expectRes(res, 200);
      await expect(agenda.status).toHaveText(STATUS.confirmed);
    }
  });
}

test(...tc('TC-098'), async ({ api }) => {
  const original = await api.confirmed({}, { entity: 'BCP', operation: 'AB0012' });
  expect((await api.cancel(original.id, { reason: 'Indisponibilidad Paciente' })).status).toBe(200);
  const second = await api.book({ patient: PAC_B });
  expectRes(await api.pay(second.id, { entity: 'BCP', operation: 'AB0012' }), 202, 'DUP-01');
});

test(...tc('TC-099'), async ({ api }) => {
  const payment = { entity: 'Yape', operation: 'YP5555' };
  await api.duplicated(payment);
  const third = await api.book({ patient: PAC_C, time: '15:00' });
  const res = await api.pay(third.id, payment);
  expectRes(res, 202, 'DUP-01');
  expect(res.body.appointment.status).toBe(STATUS.pending);
});

for (const id of ['TC-100', 'TC-101'] as const) {
  test(...tc(id), async ({ api, login, agenda }) => {
    const payment = { entity: 'BCP', operation: 'AB0012' };
    const original = await api.confirmed({}, payment);
    await login.loginAs('rec1');
    await agenda.openDetail(original.id);
    const res = await agenda.cancel('Reprogramación de Cita', { date: '2026-12-22', time: '11:00' });
    expect(res.body.rescheduled).toMatchObject({ status: STATUS.confirmed, payment: { operation: 'AB0012', transferred: true } });
    expect(await api.table('incidents')).toHaveLength(0);
    if (id === 'TC-101') {
      const other = await api.book({ patient: PAC_B });
      expectRes(await api.pay(other.id, payment), 202, 'DUP-01');
    }
  });
}

test(...tc('TC-102'), async ({ api }) => {
  const first = await api.book();
  const second = await api.book({ patient: PAC_B, time: '11:00' });
  await api.token('rec2');
  const payment = { entity: 'BCP', operation: 'XY7788' };
  const results = await Promise.all([api.pay(first.id, payment, 'rec1'), api.pay(second.id, payment, 'rec2')]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 202]);
  expect((await api.list()).map((a) => a.status).sort()).toEqual([STATUS.confirmed, STATUS.pending]);
});

for (const [id, clock, indicator] of [
  ['TC-103', '2026-12-10 10:15:00', 'Normal'],
  ['TC-104', '2026-12-11 05:59:59', 'Normal'],
  ['TC-105', '2026-12-11 06:00:00', 'Por vencer'],
] as const) {
  test(...tc(id), async ({ api, login, supervisor }) => {
    await api.clock('2026-12-10 10:00:00');
    const { pending } = await api.duplicated();
    await api.clock(clock);
    await login.loginAs('sup1');
    await supervisor.openTray();
    await expect(supervisor.row(pending.id).getByRole('cell', { name: indicator, exact: true })).toBeVisible();
    expect((await api.get(pending.id)).status).toBe(STATUS.pending);
  });
}
