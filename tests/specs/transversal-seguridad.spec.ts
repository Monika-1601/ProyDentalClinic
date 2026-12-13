import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { PAC_A } from '../data/masters.ts';
import type { LoginPage } from '../pages/LoginPage.ts';

const lock = async (login: LoginPage) => {
  await login.page.goto('/');
  for (let i = 0; i < 5; i++) expectRes(await login.submit('rec1', 'Clave#Erronea1'), 401, 'AUTH-00');
};

test(...tc('TC-166'), async ({ login }) => {
  await lock(login);
  expectRes(await login.submit('rec1', 'Clave#Erronea1'), 423, 'AUTH-02');
  await login.expectAlert('AUTH-02');
});

test(...tc('TC-167'), async ({ api, login }) => {
  await lock(login);
  await api.clock('2026-12-09 10:14:59');
  expectRes(await login.submit('rec1'), 423, 'AUTH-02');
  await api.clock('2026-12-09 10:15:00');
  expect((await login.submit('rec1')).status).toBe(200);
});

test(...tc('TC-168'), async ({ api, login, agenda }) => {
  await api.patient(PAC_A);
  await login.loginAs('rec1');
  await agenda.fillBooking({ time: '16:00' });
  await api.clock('2026-12-09 10:30:00', false);
  const res = await agenda.submitting(/\/api\/appointments$/, () => agenda.bookButton.click());
  expectRes(res, 401, 'AUTH-03');
  await expect(login.form).toBeVisible();
  await login.submit('rec1');
  await expect(agenda.bookingForm.locator('[name=docNumber]')).toHaveValue(PAC_A.docNumber);
  await expect(agenda.bookingForm.locator('[name=time]')).toHaveValue('16:00');
});
