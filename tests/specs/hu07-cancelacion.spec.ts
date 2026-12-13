import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { PAC_B, STATUS } from '../data/masters.ts';
import type { Api } from '../support/api.ts';

const REPROGRAM = 'Reprogramación de Cita';
const NEW_SLOT = { date: '2026-12-22', time: '11:00' };
const request = async (api: Api) => {
  await api.clock('2026-12-10 10:00:00');
  return api.duplicated({ entity: 'Plin', operation: '987654' }, { date: '2026-12-16', time: '11:00' });
};

// Cancelación de una cita Programada: [caso, motivo, detalle, http, código]
const cancellations: [Parameters<typeof tc>[0], string, string | undefined, number, string?][] = [
  ['TC-126', '', undefined, 422, 'CAN-01'],
  ['TC-127', 'Indisponibilidad Paciente', undefined, 200],
  ['TC-128', 'Otro', '', 422, 'CAN-02'],
  ['TC-129', 'Otro', 'Viaj', 422, 'CAN-02'],
  ['TC-130', 'Otro', 'Viajo', 200],
  ['TC-131', 'Otro', 'A'.repeat(200), 200],
  ['TC-132', 'Otro', 'A'.repeat(201), 422, 'CAN-02'],
  ['TC-133', 'Duplicidad', undefined, 422, 'CAN-04'],
];
for (const [id, reason, detail, status, code] of cancellations) {
  test(...tc(id), async ({ api, login, agenda }) => {
    const appointment = await api.book();
    await login.loginAs('rec1');
    await agenda.openDetail(appointment.id);
    expectRes(await agenda.cancel(reason, { detail }), status, code);
    if (status === 200) {
      await expect(agenda.status).toHaveText(STATUS.cancelled);
      await expect(agenda.marks).toContainText('Liberada · Sin devolución de dinero');
      expect((await agenda.book()).status).toBe(201); // el horario quedó libre
    } else {
      await agenda.expectAlert(code!);
      expect((await api.get(appointment.id)).status).toBe(STATUS.scheduled);
    }
  });
}

for (const [id, clock, refund] of [
  ['TC-134', '2026-12-18 09:59:59', 'Con devolución de dinero'],
  ['TC-135', '2026-12-18 10:00:00', 'Con devolución de dinero'],
  ['TC-136', '2026-12-18 10:00:01', 'Sin devolución de dinero'],
] as const) {
  test(...tc(id), async ({ api, login, agenda }) => {
    const appointment = await api.confirmed({ date: '2026-12-20' });
    await api.clock(clock);
    await login.loginAs('rec1');
    await agenda.openDetail(appointment.id);
    expect((await agenda.cancel('Indisponibilidad Paciente')).status).toBe(200);
    await expect(agenda.marks).toContainText(`Liberada · ${refund}`);
    const notified = (await api.table('outbox')).filter((m) => m.kind === 'DEVOLUCION');
    expect(notified).toHaveLength(refund.startsWith('Con') ? 2 : 0);
  });
}

test(...tc('TC-137'), async ({ api, login, agenda }) => {
  const original = await api.confirmed({}, { entity: 'BCP', operation: 'AB0012' });
  await login.loginAs('rec1');
  await agenda.openDetail(original.id);
  const res = await agenda.cancel(REPROGRAM, NEW_SLOT);
  expect(res.status).toBe(200);
  expect(res.body.appointment).toMatchObject({ status: STATUS.cancelled, released: 'Reprogramada', refund: 'Sin devolución de dinero' });
  expect(res.body.rescheduled).toMatchObject({ status: STATUS.confirmed, start: '2026-12-22 11:00', payment: { operation: 'AB0012' } });
  expect(await api.table('incidents')).toHaveLength(0);
  expect((await api.table('outbox')).filter((m) => m.appointment_id === res.body.rescheduled.id)).toHaveLength(2);
});

test(...tc('TC-138'), async ({ api, login, agenda }) => {
  const original = await api.confirmed();
  await api.book({ patient: PAC_B, ...NEW_SLOT });
  await login.loginAs('rec1');
  await agenda.openDetail(original.id);
  expectRes(await agenda.cancel(REPROGRAM, NEW_SLOT), 409, 'HOR-01');
  expect(await api.get(original.id)).toMatchObject({ status: STATUS.confirmed, start: '2026-12-15 10:00' });
});

test(...tc('TC-139'), async ({ api, login, agenda }) => {
  const original = await api.book();
  await api.clock('2026-12-11 12:00:00');
  await login.loginAs('rec1');
  await agenda.openDetail(original.id);
  const res = await agenda.cancel(REPROGRAM, NEW_SLOT);
  expect(res.body.appointment).toMatchObject({ released: 'Reprogramada', refund: 'Sin devolución de dinero' });
  expect(res.body.rescheduled).toMatchObject({ status: STATUS.scheduled, overdue: false });
});

test(...tc('TC-140'), async ({ api, login, agenda }) => {
  const { pending } = await request(api);
  await login.loginAs('rec1');
  await agenda.openDetail(pending.id);
  expect((await agenda.cancel('Indisponibilidad Paciente')).status).toBe(200);
  await expect(agenda.marks).toContainText('Liberada · Sin devolución de dinero');
  expect((await api.table('incidents'))[0].status).toBe('Cancelada manual');
});

test(...tc('TC-141'), async ({ api, login, agenda }) => {
  await api.clock('2026-12-10 10:00:00');
  const appointment = await api.book();
  await api.clock('2026-12-11 10:00:00');
  await login.loginAs('rec1');
  await agenda.openDetail(appointment.id);
  expect((await agenda.sendNotice()).status).toBe(200);
  expect((await api.table('outbox')).filter((m) => m.kind === 'PLAZO').map((m) => m.channel)).toEqual(['email', 'whatsapp']);
  await expect(agenda.status).toHaveText(STATUS.scheduled);
  expect((await agenda.cancel('Otro', { detail: 'Plazo de 24 h vencido' })).status).toBe(200);
  await expect(agenda.status).toHaveText(STATUS.cancelled);
});

for (const [id, clock, status] of [
  ['TC-142', '2026-12-11 09:59:59', STATUS.pending],
  ['TC-143', '2026-12-11 10:00:00', STATUS.cancelled],
] as const) {
  test(...tc(id), async ({ api, login, agenda }) => {
    const { pending } = await request(api);
    await api.clock(clock);
    await api.runJob();
    await login.loginAs('rec1');
    await agenda.openDetail(pending.id);
    await expect(agenda.status).toHaveText(status);
  });
}

test(...tc('TC-144'), async ({ api, login, agenda }) => {
  const { pending } = await request(api);
  const messagesBefore = (await api.table('outbox')).length;
  await api.clock('2026-12-11 10:00:00');
  await api.runJob();
  await login.loginAs('rec1');
  await agenda.openDetail(pending.id);
  await expect(agenda.marks).toHaveText('Duplicidad · Liberada · Sin devolución de dinero');
  await expect(agenda.notices.first()).toContainText('automáticamente por duplicidad');
  expect((await api.table('audit')).at(-1)).toMatchObject({ user: 'SISTEMA', action: 'CANCELACION_AUTOMATICA' });
  expect((await api.table('incidents'))[0].status).toBe('Cancelada automática');
  expect(await api.table('outbox')).toHaveLength(messagesBefore);
  expect((await agenda.book({ patient: PAC_B, date: '2026-12-16', time: '11:00' })).status).toBe(201);
});

test(...tc('TC-145'), async ({ api }) => {
  const { pending } = await request(api);
  await api.job(false);
  await api.token('sup1');
  await api.clock('2026-12-11 10:00:05');
  expect(await api.get(pending.id)).toMatchObject({ status: STATUS.cancelled, reason: 'Duplicidad' });
  expectRes(await api.approve(pending.id), 409, 'SUP-04');
});

test(...tc('TC-146'), async ({ api }) => {
  const appointment = await api.book();
  await api.clock('2026-12-10 16:00:00');
  await api.runJob();
  expect(await api.get(appointment.id)).toMatchObject({ status: STATUS.scheduled, overdue: true });
  const clash = await api.call('POST', '/api/appointments', api.bookingData());
  expect(clash.body.code).toBe('HOR-01');
});

test(...tc('TC-147'), async ({ api }) => {
  const appointment = await api.book();
  await api.cancel(appointment.id, { reason: 'Indisponibilidad Paciente' });
  expectRes(await api.cancel(appointment.id, { reason: 'Indisponibilidad Paciente' }), 409, 'CAN-03');
});

test(...tc('TC-148'), async ({ api }) => {
  const { pending } = await request(api);
  await api.token('sup1');
  const [cancellation, approval] = await Promise.all([api.cancel(pending.id, { reason: 'Indisponibilidad Paciente' }), api.approve(pending.id)]);
  const after = await api.get(pending.id);
  expect(cancellation.status).toBe(200);
  expect(after.status).toBe(STATUS.cancelled);
  // Si ganó la cancelación, la aprobación falla; si ganó la aprobación, se canceló después la cita Confirmada.
  if (approval.status !== 200) expectRes(approval, 409, 'SUP-03');
});
