import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { PAC_A, STATUS } from '../data/masters.ts';
import type { Api } from '../support/api.ts';

const VOUCHER = 'Pago real validado por voucher';
/** Solicitud pendiente creada el 2026-12-10 10:00 para una cita del 2026-12-15 10:00. */
const request = async (api: Api) => {
  await api.clock('2026-12-10 10:00:00');
  return api.duplicated();
};

test(...tc('TC-106'), async ({ api, login, supervisor }) => {
  const { pending } = await request(api);
  await login.loginAs('sup1');
  await supervisor.review(pending.id);
  await expect(supervisor.field('Paciente')).toContainText("Ana María Núñez O'Connor");
  await expect(supervisor.field('Paciente')).toContainText('Luis Torres Vega');
  await expect(supervisor.field('Tipo y N° de documento')).toContainText('DNI 45678912');
  await expect(supervisor.field('Fecha y hora')).toContainText('2026-12-15 12:00');
  await expect(supervisor.field('Odontólogo')).toContainText('Dr. Ruiz');
  await expect(supervisor.field('Monto')).toContainText('S/ 150.00');
  await expect(supervisor.field('Usuario')).toContainText('rec1');
  await expect(supervisor.field('Fecha de registro')).toContainText('2026-12-10 10:00');
});

// Aprobaciones: [caso, usuario, reloj al resolver, sustento, http, código]
const approvals: [Parameters<typeof tc>[0], string, string, string, number, string?][] = [
  ['TC-107', 'sup1', '2026-12-10 10:15:00', 'Operación válida: pago compartido de familiares', 200],
  ['TC-110', 'sup1', '2026-12-10 10:15:00', 'Pago real', 422, 'SUP-01'],
  ['TC-111', 'sup1', '2026-12-10 10:15:00', 'Pago real.', 200],
  ['TC-112', 'sup1', '2026-12-10 10:15:00', 'A'.repeat(500), 200],
  ['TC-113', 'sup1', '2026-12-10 10:15:00', 'A'.repeat(501), 422, 'SUP-01'],
  ['TC-115', 'adm1', '2026-12-10 10:15:00', 'Pago compartido autorizado por el paciente', 200],
  ['TC-120', 'sup1', '2026-12-10 10:15:00', VOUCHER, 200],
  ['TC-121', 'sup1', '2026-12-11 09:59:59', VOUCHER, 200],
];
for (const [id, user, clock, text, status, code] of approvals) {
  test(...tc(id), async ({ api, login, supervisor }) => {
    const { pending } = await request(api);
    await api.clock(clock);
    await login.loginAs(user);
    await supervisor.review(pending.id);
    expectRes(await supervisor.approve(text), status, code);
    const after = await api.get(pending.id);
    if (status === 200) {
      expect(after.status).toBe(STATUS.confirmed);
      expect(await api.table('audit')).toContainEqual(expect.objectContaining({ action: 'APROBACION', user, detail: text }));
      expect((await api.table('outbox')).filter((m) => m.appointment_id === pending.id)).toHaveLength(2);
    } else {
      expect(after.status).toBe(STATUS.pending);
      await supervisor.expectAlert(code!);
    }
  });
}

test(...tc('TC-108'), async ({ api, login, supervisor }) => {
  const { original, pending } = await request(api);
  const text = 'Error de digitación en la cita original, el N° correcto es 987645';
  await login.loginAs('sup1');
  await supervisor.review(pending.id);
  expect((await supervisor.approve(text, true)).status).toBe(200);
  const after = await api.get(original.id);
  expect(after).toMatchObject({ status: STATUS.confirmed, observation: text, payment: original.payment });
  expect((await api.get(pending.id)).status).toBe(STATUS.confirmed);
});

test(...tc('TC-109'), async ({ api, login, supervisor }) => {
  const { pending } = await request(api);
  await api.clock('2026-12-10 11:00:00');
  await login.loginAs('sup1');
  await supervisor.review(pending.id);
  const res = await supervisor.reject('Voucher ya utilizado en otra cita');
  expect(res.status).toBe(200);
  expect(res.body.appointment).toMatchObject({ status: STATUS.scheduled, overdue: false, payment: { annulled: true } });
  expect((await api.table('inbox'))[0].message).toContain('rechazó');
  await api.clock('2026-12-11 10:59:59');
  expect((await api.get(pending.id)).overdue).toBe(false);
  await api.clock('2026-12-11 11:00:00');
  expect((await api.get(pending.id)).overdue).toBe(true);
});

test(...tc('TC-114'), async ({ api, login, supervisor }) => {
  const { pending } = await request(api);
  await login.loginAs('sup1');
  await supervisor.review(pending.id);
  expectRes(await supervisor.reject(''), 422, 'SUP-01');
  expect((await api.get(pending.id)).status).toBe(STATUS.pending);
});

test(...tc('TC-116'), async ({ api }) => {
  const { pending } = await request(api);
  expectRes(await api.approve(pending.id, { justification: VOUCHER }, 'rec1'), 403, 'SUP-02');
  expect((await api.get(pending.id)).status).toBe(STATUS.pending);
});

test(...tc('TC-117'), async ({ api }) => {
  const { pending } = await request(api);
  await api.token('sup1');
  await api.token('adm1');
  const results = await Promise.all([api.approve(pending.id), api.reject(pending.id, 'Voucher ya utilizado', 'adm1')]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 409)!.body.code).toBe('SUP-03');
});

test(...tc('TC-118'), async ({ api }) => {
  await api.patient(PAC_A);
  expectRes(await api.call('POST', '/api/appointments', api.bookingData(), 'sup1'), 403, 'ROL-01');
});

test(...tc('TC-119'), async ({ api, login, supervisor }) => {
  await api.confirmed({ time: '12:00' }, { entity: 'Plin', operation: '987654' });
  const second = await api.book();
  await api.clock('2026-12-15 23:00:00');
  expect((await api.pay(second.id, { entity: 'Plin', operation: '987654' })).status).toBe(202);
  await login.loginAs('sup1');
  await supervisor.review(second.id);
  await api.clock('2026-12-16 00:30:00');
  expectRes(await supervisor.approve(VOUCHER), 422, 'CON-01');
  expect((await api.get(second.id)).status).toBe(STATUS.pending);
});

test(...tc('TC-122'), async ({ api, login, supervisor }) => {
  const { pending } = await request(api);
  await login.loginAs('sup1');
  await supervisor.review(pending.id);
  await api.clock('2026-12-11 10:00:00');
  expectRes(await supervisor.approve(VOUCHER), 409, 'SUP-04');
  await supervisor.expectAlert('SUP-04');
  expect(await api.get(pending.id)).toMatchObject({ status: STATUS.cancelled, reason: 'Duplicidad' });
});

test(...tc('TC-123'), async ({ api }) => {
  const { pending } = await request(api);
  await api.token('sup1');
  await api.clock('2026-12-11 10:00:00');
  const [approval] = await Promise.all([api.approve(pending.id), api.runJob()]);
  const after = await api.get(pending.id);
  if (approval.status === 200) {
    expect(after.status).toBe(STATUS.confirmed);
    expect((await api.table('audit')).map((a) => a.action)).not.toContain('CANCELACION_AUTOMATICA');
  } else {
    expectRes(approval, 409, 'SUP-04');
    expect(after).toMatchObject({ status: STATUS.cancelled, reason: 'Duplicidad' });
  }
});

test(...tc('TC-124'), async ({ page, api, login, supervisor, agenda }) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss(); });
  const { original, pending } = await request(api);
  const text = '<script>alert(1)</script> Pago validado manualmente';
  await login.loginAs('sup1');
  await supervisor.review(pending.id);
  expect((await supervisor.approve(text, true)).status).toBe(200);
  await agenda.openDetail(original.id);
  await expect(agenda.observation).toHaveText(`Observación: ${text}`);
  expect(dialogs).toEqual([]);
});

test(...tc('TC-125'), async ({ api }) => {
  await api.bulk(124);
  for (const id of [123, 124]) {
    const res = await api.call('GET', `/api/supervisor/duplicates/${id}`, undefined, 'rec1');
    expectRes(res, 403, 'SUP-02');
    expect(Object.keys(res.body)).toEqual(['code', 'message']);
  }
});
