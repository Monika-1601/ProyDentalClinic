import { expect, type Locator, type Page } from '@playwright/test';
import type { Res } from '../support/api.ts';

export class BasePage {
  readonly page: Page;
  readonly alert: Locator;

  constructor(page: Page) {
    this.page = page;
    this.alert = page.locator('#alert');
  }

  /** Ejecuta una acción de UI y devuelve la respuesta de la API que provocó. */
  async submitting(path: RegExp, action: () => Promise<unknown>): Promise<Res> {
    const waiting = this.page.waitForResponse((r) => path.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
    await action();
    const response = await waiting;
    return { status: response.status(), body: await response.json() };
  }

  async open(view: 'Pacientes' | 'Agenda' | 'Supervisor' | 'Reportes' | 'Catálogo') {
    await this.page.getByRole('navigation').getByRole('button', { name: view, exact: true }).click();
  }

  async expectAlert(code: string) {
    await expect(this.alert).toHaveAttribute('data-code', code);
  }
}
