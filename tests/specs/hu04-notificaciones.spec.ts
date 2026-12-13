import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { PAC_C, STATUS } from '../data/masters.ts';
import type { Api } from '../support/api.ts';

const sent = async (api: Api) => (await api.table('outbox')).filter((m) => m.kind === 'CONFIRMACION');
const resendTimes = async (api: Api, id: number, times: number) => {
  for (let i = 0; i < times; i++) expect((await api.call('POST', `/api/appointments/${id}/resend`, {})).status).toBe(200);
};

test(...tc('TC-083'), async ({ api, login, agenda }) => {
  const appointment = await api.book();
  await login.loginAs('rec1');
  await agenda.openDetail(appointment.id);
  await agenda.pay({ operation: 'YP20261209010' });
  await expect(agenda.channels).toContainText('Correo: ENVIADO · WhatsApp: ENVIADO', { timeout: 60_000 });
  expect((await sent(api)).map((m) => m.recipient).sort()).toEqual(['+51987654321', 'ana.nunez@mail.com']);
});

test(...tc('TC-084'), async ({ api }) => {
  await api.confirmed({}, { operation: 'YP20261209010' });
  const [message] = await sent(api);
  for (const text of ['Cita N° C-0001', "Ana María Núñez O'Connor", '2026-12-15 10:00', 'Dr. Ruiz', 'Consultorio 1', 'S/ 150.00', '******9010'])
    expect(message.body).toContain(text);
  expect(message.body).not.toContain('YP20261209010');
});

for (const [id, modes, expected] of [
  ['TC-085', { whatsapp: 'timeout' }, 'Correo: ENVIADO · WhatsApp: FALLIDO'],
  ['TC-086', { email: 'error' }, 'Correo: FALLIDO · WhatsApp: ENVIADO'],
  ['TC-087', { email: 'error', whatsapp: 'timeout' }, 'Correo: FALLIDO · WhatsApp: FALLIDO'],
] as const) {
  test(...tc(id), async ({ api, login, agenda }) => {
    const appointment = await api.book();
    await api.channels(modes);
    await login.loginAs('rec1');
    await agenda.openDetail(appointment.id);
    expect((await agenda.pay({ operation: 'YP20261209011' })).status).toBe(200);
    await expect(agenda.status).toHaveText(STATUS.confirmed);
    await expect(agenda.channels).toContainText(expected);
    await expect(agenda.resendButton).toBeEnabled();
  });
}

for (const [id, previous] of [['TC-088', 0], ['TC-089', 2]] as const) {
  test(...tc(id), async ({ api, login, agenda }) => {
    const appointment = await api.confirmed();
    await resendTimes(api, appointment.id, previous);
    const before = (await sent(api)).length;
    await login.loginAs('rec1');
    await agenda.openDetail(appointment.id);
    const res = await agenda.resend();
    expect(res.status).toBe(200);
    expect(res.body.appointment.resends).toBe(previous + 1);
    expect((await sent(api)).slice(before).map((m) => m.channel)).toEqual(['email', 'whatsapp']);
  });
}

test(...tc('TC-090'), async ({ api, login, agenda }) => {
  const appointment = await api.confirmed();
  await resendTimes(api, appointment.id, 3);
  const before = (await sent(api)).length;
  await login.loginAs('rec1');
  await agenda.openDetail(appointment.id);
  expectRes(await agenda.resend(), 422, 'NOT-01');
  await agenda.expectAlert('NOT-01');
  expect(await sent(api)).toHaveLength(before);
});

test(...tc('TC-091'), async ({ api, login, agenda }) => {
  const appointment = await api.confirmed();
  await login.loginAs('rec1');
  await agenda.openDetail(appointment.id);
  await agenda.resendButton.dblclick();
  await expect(agenda.channels).toContainText('Reenvíos: 1');
  expect((await api.get(appointment.id)).resends).toBe(1);
  expect(await sent(api)).toHaveLength(4);
});

test(...tc('TC-092'), async ({ api }) => {
  const appointment = await api.confirmed();
  await resendTimes(api, appointment.id, 1);
  const res = await api.call('POST', `/api/appointments/${appointment.id}/resend`, {}, 'rec2');
  expect(res.status).toBe(200);
  expect(res.body.appointment.resends).toBe(2);
});

test(...tc('TC-093'), async ({ api, login, agenda }) => {
  const appointment = await api.book({ patient: PAC_C });
  await login.loginAs('rec1');
  await agenda.openDetail(appointment.id);
  expect((await agenda.pay({ entity: 'Plin', operation: 'PL20261209020' })).status).toBe(200);
  expect((await sent(api)).map((m) => m.recipient)).toContain('+34612345678');
});
