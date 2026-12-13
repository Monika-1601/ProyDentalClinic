import { test, tc, expect, expectRes } from '../support/fixtures.ts';
import { PAC_A, patient, type PatientData } from '../data/masters.ts';

// [caso, cambios sobre PAC-A, http, código de error]
const registrations: [Parameters<typeof tc>[0], Partial<PatientData>, number, string?][] = [
  ['TC-001', {}, 201],
  ['TC-002', { docNumber: '1234567' }, 422, 'DOC-02'],
  ['TC-003', { docNumber: '12345678', firstName: 'Pedro', lastName: 'Salas Cruz', phone: '965432109', alt: '954321098', email: 'pedro.salas@mail.com' }, 201],
  ['TC-004', { docNumber: '123456789' }, 422, 'DOC-02'],
  ['TC-005', { docNumber: '1234567A' }, 422, 'DOC-02'],
  ['TC-006', { docType: 'Pasaporte', docNumber: 'AB1234567890', firstName: 'Karen', lastName: 'Lopez Díaz', phone: '943210987', alt: '932109876', email: 'karen.lopez@mail.com' }, 201],
  ['TC-007', { docType: 'Pasaporte', docNumber: 'AB12345678901' }, 422, 'DOC-03'],
  ['TC-008', { docType: 'Pasaporte', docNumber: 'AB-12345' }, 422, 'DOC-03'],
  ['TC-009', { docType: 'Carnet de Extranjería', docNumber: 'CE0012345678', firstName: 'Jorge', lastName: 'Pérez Mora', phone: '921098765', alt: '910987654', email: 'jorge.perez@mail.com' }, 201],
  ['TC-010', { docType: '' }, 422, 'DOC-01'],
  ['TC-011', { phone: '87654321' }, 422, 'CEL-01'],
  ['TC-012', { docNumber: '31245678', phone: '912345678', alt: '923456789' }, 201],
  ['TC-013', { phone: '9123456789' }, 422, 'CEL-01'],
  ['TC-014', { phone: '812345678' }, 422, 'CEL-01'],
  ['TC-015', { phoneCode: '+1', phone: '123' }, 422, 'CEL-02'],
  ['TC-016', { docNumber: '31245679', phoneCode: '+1', phone: '1234' }, 201],
  ['TC-017', { docNumber: '31245680', phoneCode: '+1', phone: '123456789012' }, 201],
  ['TC-018', { phoneCode: '+1', phone: '1234567890123' }, 422, 'CEL-02'],
  ['TC-019', { phoneCode: '+1234' }, 422, 'CEL-03'],
  ['TC-020', { altCode: '+51', alt: '987654321' }, 422, 'CEL-04'],
  ['TC-021', { docNumber: '31245681', altCode: '+1', alt: '987654321' }, 201],
  ['TC-022', { email: 'ana.nunez@' }, 422, 'MAIL-01'],
  ['TC-023', { firstName: '', lastName: '' }, 422, 'NOM-01'],
];

for (const [id, changes, status, code] of registrations) {
  test(...tc(id), async ({ api, login, patients }) => {
    await login.loginAs('rec1');
    const res = await patients.register(patient(changes));
    expectRes(res, status, status === 201 ? res.body.code : code);
    if (status === 201) {
      expect(res.body.code).toMatch(/^P-\d{4}$/);
      await expect(patients.alert).toContainText('Ficha guardada');
    } else {
      await patients.expectAlert(code!);
      expect(await api.table('patients')).toHaveLength(0);
    }
  });
}

test(...tc('TC-024'), async ({ api, login, patients }) => {
  await api.patient(PAC_A);
  await login.loginAs('rec1');
  expectRes(await patients.register(patient({ firstName: 'Ana', lastName: 'Pérez' })), 409, 'DOC-04');
  await patients.expectAlert('DOC-04');
});

test(...tc('TC-025'), async ({ api, login, patients }) => {
  await api.patient(patient({ docNumber: '12345678' }));
  await login.loginAs('rec1');
  const res = await patients.register(patient({
    docType: 'Pasaporte', docNumber: '12345678', firstName: 'Rosa', lastName: 'Vidal Soto', phone: '987001122', alt: '987003344', email: 'rosa.vidal@mail.com',
  }));
  expect(res.status).toBe(201);
  expect(await api.table('patients')).toHaveLength(2);
});

test(...tc('TC-026'), async ({ login, patients }) => {
  const names = { firstName: 'María-José', lastName: "Ñuñez O'Connor" };
  await login.loginAs('rec1');
  expect((await patients.register(patient(names))).status).toBe(201);
  await patients.search('DNI', PAC_A.docNumber);
  await expect(patients.searchResult).toContainText("María-José Ñuñez O'Connor");
});

test(...tc('TC-027'), async ({ page, login, patients }) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await login.loginAs('rec1');
  expectRes(await patients.register(patient({ firstName: '<script>alert(1)</script>' })), 422, 'NOM-01');
  expect(dialogs).toEqual([]);
});

test(...tc('TC-028'), async ({ api, login, patients }) => {
  await login.loginAs('rec1');
  expect((await patients.register(patient({ lastName: "' OR 1=1 --" }))).status).toBe(201);
  const rows = await api.table('patients');
  expect(rows).toHaveLength(1);
  expect(rows[0].last_name).toBe("' OR 1=1 --");
});

test(...tc('TC-029'), async ({ api, login, patients }) => {
  await api.patient(PAC_A);
  await login.loginAs('rec1');
  const res = await patients.search('DNI', PAC_A.docNumber);
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject(PAC_A);
  await expect(patients.searchResult).toContainText(PAC_A.email);
});

test(...tc('TC-030'), async ({ login, patients }) => {
  await login.loginAs('rec1');
  expectRes(await patients.search('DNI', '99999999'), 404, 'PAC-01');
  await patients.expectAlert('PAC-01');
});
