import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { STATUS, type Payment } from '../data/masters.ts';

const ENTITIES = ['Yape', 'Plin', 'BCP', 'BBVA', 'Interbank', 'Scotiabank', 'Banco de la Nación'];
const late = (operation: string): Payment => ({ entity: 'BBVA', operation, paidAt: '2026-12-14 18:00' });

// Pago sobre una cita Programada del 2026-12-15 10:00: [caso, reloj, pago, http, código]
const payments: [Parameters<typeof tc>[0], string | null, Payment, number, string?][] = [
  ['TC-058', null, { entity: 'BCP', operation: '00012345' }, 200],
  ['TC-062', null, { entity: '', operation: '1234567' }, 422, 'PAG-02'],
  ['TC-063', null, { entity: 'BCP', operation: 'AB 0012' }, 422, 'PAG-03'],
  ['TC-064', null, { entity: 'BCP', operation: 'AB-0012' }, 422, 'PAG-03'],
  ['TC-065', null, { entity: 'BCP', operation: '' }, 422, 'PAG-03'],
  ['TC-066', null, { operation: 'YP0001', amount: '0.00' }, 422, 'PAG-04'],
  ['TC-067', null, { operation: 'YP0002', amount: '0.01' }, 200],
  ['TC-068', null, { operation: 'YP0003', amount: '99999.99' }, 200],
  ['TC-069', null, { operation: 'YP0004', amount: '100000.00' }, 422, 'PAG-04'],
  ['TC-070', null, { operation: 'YP0005', amount: '150.005' }, 422, 'PAG-04'],
  ['TC-071', null, { operation: 'YP0006', amount: '-50.00' }, 422, 'PAG-04'],
  ['TC-072', null, { operation: 'YP0007', paidAt: '2026-12-15 10:01' }, 422, 'PAG-05'],
  ['TC-073', null, { operation: 'YP0008', paidAt: '2026-12-10 09:00' }, 422, 'PAG-05'],
  ['TC-074', null, { operation: 'YP0009', paidAt: '2025-01-10 08:00' }, 200],
  ['TC-075', null, { operation: 'YP0010', fullPayment: false }, 422, 'PAG-06'],
  ['TC-078', '2026-12-15 09:59:59', late('BB20261215001'), 200],
  ['TC-079', '2026-12-15 10:15:00', late('BB20261215002'), 200],
  ['TC-080', '2026-12-15 23:59:59', late('BB20261215003'), 200],
  ['TC-081', '2026-12-16 00:00:00', late('BB20261215004'), 422, 'CON-01'],
  ['TC-082', '2026-12-16T04:59:59Z', late('BB20261215005'), 200],
];
for (const [id, clock, payment, status, code] of payments) {
  test(...tc(id), async ({ api, login, agenda }) => {
    const appointment = await api.book();
    if (clock) await api.clock(clock);
    await login.loginAs('rec1');
    await agenda.openDetail(appointment.id);
    const res = await agenda.pay(payment);
    expectRes(res, status, code);
    if (status === 200) {
      await expect(agenda.status).toHaveText(STATUS.confirmed);
      if (payment.operation) expect(res.body.appointment.payment.operation).toBe(payment.operation);
    } else {
      await agenda.expectAlert(code!);
      expect((await api.get(appointment.id)).status).toBe(STATUS.scheduled);
    }
  });
}

test(...tc('TC-057'), async ({ page, api, login, agenda }) => {
  const appointment = await api.book();
  await login.loginAs('rec1');
  await agenda.openDetail(appointment.id);
  // Se retrasa la respuesta para poder observar el botón desactivado.
  await page.route('**/confirm', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await agenda.fillPayment();
  const started = Date.now();
  const response = agenda.submitPayment();
  await expect(agenda.payButton).toBeDisabled();
  expect((await response).status).toBe(200);
  expect(Date.now() - started).toBeLessThanOrEqual(500 + 2000);
  await expect(agenda.status).toHaveText(STATUS.confirmed);
});

test(...tc('TC-059'), async ({ api, login, catalog }) => {
  expect((await api.call('GET', '/api/catalog')).body.entities).toEqual(ENTITIES);
  await login.loginAs('rec1');
  await expect(catalog.paymentOptions).toHaveText(['Seleccione', ...ENTITIES]);
});

test(...tc('TC-060'), async ({ api, login, catalog }) => {
  const existing = await api.confirmed();
  await login.loginAs('adm1');
  expect((await catalog.addEntity('Caja Arequipa')).status).toBe(201);
  await expect(catalog.paymentOptions).toHaveText(['Seleccione', ...ENTITIES, 'Caja Arequipa']);
  expect((await api.get(existing.id)).payment).toEqual(existing.payment);
});

test(...tc('TC-061'), async ({ api }) => {
  expectRes(await api.call('POST', '/api/catalog/entities', { name: 'Banco Falso' }), 403, 'ROL-01');
  expect((await api.call('GET', '/api/catalog')).body.entities).toEqual(ENTITIES);
});

test(...tc('TC-076'), async ({ api }) => {
  const appointment = await api.book();
  const payment = { operation: 'YP20261209002' };
  const first = await api.pay(appointment.id, payment, 'rec1', 'k-201');
  const retry = await api.pay(appointment.id, payment, 'rec1', 'k-201');
  expect([first.status, retry.status]).toEqual([200, 200]);
  expect(retry.body.appointment.id).toBe(appointment.id);
  expect(await api.table('payments')).toHaveLength(1);
  expect(await api.table('outbox')).toHaveLength(2);
});

test(...tc('TC-077'), async ({ api, login, agenda }) => {
  const appointment = await api.book();
  await login.loginAs('rec1');
  await agenda.openDetail(appointment.id);
  await agenda.fillPayment({ entity: 'Plin', operation: 'PL20261209001' });
  await agenda.payButton.dblclick();
  await expect(agenda.status).toHaveText(STATUS.confirmed);
  expect(await api.table('payments')).toHaveLength(1);
  expect(await api.table('incidents')).toHaveLength(0);
});
