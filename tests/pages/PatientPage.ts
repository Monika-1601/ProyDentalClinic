import { BasePage } from './BasePage.ts';
import type { PatientData } from '../data/masters.ts';

export class PatientPage extends BasePage {
  get form() { return this.page.locator('#patient-form'); }
  get searchForm() { return this.page.locator('#search-form'); }
  get searchResult() { return this.page.locator('#search-result'); }

  async register(p: PatientData) {
    await this.open('Pacientes');
    await this.form.locator('[name=docType]').selectOption(p.docType);
    for (const field of ['docNumber', 'firstName', 'lastName', 'phoneCode', 'phone', 'altCode', 'alt', 'email'] as const)
      await this.form.locator(`[name=${field}]`).fill(p[field]);
    return this.submitting(/\/api\/patients$/, () => this.form.getByRole('button', { name: 'Guardar ficha' }).click());
  }

  async search(docType: string, docNumber: string) {
    await this.open('Pacientes');
    await this.searchForm.locator('[name=docType]').selectOption(docType);
    await this.searchForm.locator('[name=docNumber]').fill(docNumber);
    const waiting = this.page.waitForResponse(/\/api\/patients\/search/);
    await this.searchForm.getByRole('button', { name: 'Buscar' }).click();
    const response = await waiting;
    return { status: response.status(), body: await response.json() };
  }
}
