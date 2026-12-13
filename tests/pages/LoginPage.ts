import { expect } from '@playwright/test';
import { BasePage } from './BasePage.ts';
import { PASSWORD } from '../data/masters.ts';

export class LoginPage extends BasePage {
  get form() { return this.page.locator('#login-form'); }

  async submit(username: string, password = PASSWORD) {
    await this.form.getByLabel('Usuario').fill(username);
    await this.form.getByLabel('Clave').fill(password);
    return this.submitting(/\/api\/login$/, () => this.form.getByRole('button', { name: 'Ingresar' }).click());
  }

  async loginAs(username: string) {
    await this.page.goto('/');
    if (!(await this.form.isVisible())) await this.page.getByRole('button', { name: 'Salir' }).click();
    expect((await this.submit(username)).status).toBe(200);
    await expect(this.page.locator('#who')).toContainText(username);
    // Espera a que carguen los catálogos antes de operar.
    await expect(this.page.locator('#appointment-form select[name=dentistId] option')).not.toHaveCount(0);
  }
}
