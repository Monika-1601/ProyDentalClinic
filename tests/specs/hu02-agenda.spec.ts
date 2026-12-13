import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { PAC_A, PAC_B, STATUS, patient, type Booking } from '../data/masters.ts';

test(...tc('TC-031'), async ({ api, login, agenda }) => {
  await api.patient(PAC_A);
  await login.loginAs('rec1');
  const started = Date.now();
  const res = await agenda.book();
  expect(Date.now() - started).toBeLessThanOrEqual(2000 + 1000); // 2 s de respuesta + margen del clic
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ status: STATUS.scheduled, start: '2026-12-15 10:00' });
});

// Intento de cita contra una existente: [caso, cita existente (PAC-A, Dr. Ruiz, C1, 10:00), intento, http, código]
const overlaps: [Parameters<typeof tc>[0], Booking, number, string?][] = [
  ['TC-032', { patient: PAC_B, roomId: 'C2', time: '09:00' }, 201],
  ['TC-033', { patient: PAC_B, roomId: 'C2', time: '09:30' }, 409, 'HOR-01'],
  ['TC-034', { patient: PAC_B, time: '10:00' }, 409, 'HOR-01'],
  ['TC-035', { patient: PAC_B, time: '10:30' }, 409, 'HOR-01'],
  ['TC-036', { patient: PAC_B, roomId: 'C2', time: '11:00' }, 201],
  ['TC-037', { patient: PAC_B, dentistId: 'DR-SOTO' }, 409, 'HOR-02'],
  ['TC-038', { patient: PAC_B, roomId: 'C2' }, 409, 'HOR-01'],
  ['TC-039', { patient: PAC_B, dentistId: 'DR-SOTO', roomId: 'C2' }, 201],
  ['TC-049', { dentistId: 'DR-SOTO', roomId: 'C2', time: '09:00' }, 201],
  ['TC-050', { dentistId: 'DR-SOTO', roomId: 'C2', time: '09:30' }, 409, 'HOR-05'],
  ['TC-051', { dentistId: 'DR-SOTO', roomId: 'C2', time: '10:30' }, 409, 'HOR-05'],
  ['TC-052', { dentistId: 'DR-SOTO', roomId: 'C2', time: '11:00' }, 201],
];
for (const [id, attempt, status, code] of overlaps) {
  test(...tc(id), async ({ api, login, agenda }) => {
    await api.book();
    await api.patient(PAC_B);
    await login.loginAs('rec1');
    const res = await agenda.book(attempt);
    expectRes(res, status, status === 201 ? res.body.code : code);
    if (code) await agenda.expectAlert(code);
    expect(await api.list()).toHaveLength(status === 201 ? 2 : 1);
  });
}

// Reglas de fecha: [caso, reloj, fecha, hora, http, código]
const dates: [Parameters<typeof tc>[0], string, string, string, number, string?][] = [
  ['TC-040', '2026-12-15 10:00:00', '2026-12-15', '09:00', 422, 'HOR-03'],
  ['TC-041', '2026-12-15 10:00:00', '2026-12-15', '10:00', 422, 'HOR-03'],
  ['TC-042', '2026-12-15 10:00:00', '2026-12-15', '11:00', 201],
  ['TC-053', '2026-12-09 10:00:00', '2027-12-09', '10:00', 201],
  ['TC-054', '2026-12-09 10:00:00', '2027-12-10', '10:00', 422, 'HOR-06'],
  ['TC-056', '2028-02-01 10:00:00', '2028-02-29', '10:00', 201],
];
for (const [id, clock, date, time, status, code] of dates) {
  test(...tc(id), async ({ api, login, agenda }) => {
    await api.clock(clock);
    await api.patient(PAC_A);
    await login.loginAs('rec1');
    const res = await agenda.book({ date, time });
    expectRes(res, status, status === 201 ? res.body.code : code);
    if (status === 201) expect(res.body.start).toBe(`${date} ${time}`);
    else await agenda.expectAlert(code!);
  });
}

test(...tc('TC-043'), async ({ login, agenda }) => {
  await login.loginAs('rec1');
  expectRes(await agenda.book({ patient: patient({ docNumber: '99999999' }) }), 404, 'PAC-01');
  await agenda.expectAlert('PAC-01');
});

test(...tc('TC-044'), async ({ api, login, agenda }) => {
  const appointment = await api.book();
  await login.loginAs('rec1');
  await agenda.openDetail(appointment.id);
  expectRes(await agenda.submitPayment(), 422, 'PAG-01');
  await agenda.expectAlert('PAG-01');
  await expect(agenda.status).toHaveText(STATUS.scheduled);
});

test(...tc('TC-045'), async ({ api, login, agenda }) => {
  await api.patient(PAC_A);
  await login.loginAs('rec1');
  await agenda.fillBooking();
  await agenda.bookButton.dblclick();
  await expect(agenda.alert).toContainText('programada');
  expect(await api.list()).toHaveLength(1);
  // Misma idempotency_key por API: la repetición devuelve la misma cita.
  const data = { ...api.bookingData({ time: '15:00' }), idempotency_key: 'k-101' };
  const first = await api.call('POST', '/api/appointments', data);
  const second = await api.call('POST', '/api/appointments', data);
  expect([first.status, second.status]).toEqual([201, 200]);
  expect(second.body.id).toBe(first.body.id);
});

test(...tc('TC-046'), async ({ api }) => {
  await api.patient(PAC_A);
  await api.patient(PAC_B);
  await api.token('rec1');
  await api.token('rec2');
  const results = await Promise.all([
    api.call('POST', '/api/appointments', api.bookingData(), 'rec1'),
    api.call('POST', '/api/appointments', api.bookingData({ patient: PAC_B }), 'rec2'),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)!.body.code).toBe('HOR-01');
  expect(await api.list()).toHaveLength(1);
});

for (const [id, clock, overdue] of [['TC-047', '2026-12-11 09:59:59', false], ['TC-048', '2026-12-11 10:00:00', true]] as const) {
  test(...tc(id), async ({ api, login, agenda }) => {
    await api.clock('2026-12-10 10:00:00');
    const appointment = await api.book();
    await api.clock(clock);
    await login.loginAs('rec1');
    await agenda.openDetail(appointment.id);
    await expect(agenda.overdue).toHaveText(overdue ? 'Plazo vencido' : '');
    await expect(agenda.status).toHaveText(STATUS.scheduled);
  });
}

test(...tc('TC-055'), async ({ api }) => {
  await api.patient(PAC_A);
  expectRes(await api.call('POST', '/api/appointments', api.bookingData(), 'sup1'), 403, 'ROL-01');
  expect(await api.list()).toHaveLength(0);
});
