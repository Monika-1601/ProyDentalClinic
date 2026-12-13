import { expect } from '@playwright/test';
import { BasePage } from './BasePage.ts';

export class SupervisorPage extends BasePage {
  get rows() { return this.page.locator('#pending tr'); }
  get comparison() { return this.page.locator('#compare'); }
  get justification() { return this.page.locator('#resolve-form [name=justification]'); }

  row(id: number) { return this.page.locator(`#pending tr[data-id="${id}"]`); }

  /** Fila de la vista comparativa por nombre del dato. */
  field(label: string) { return this.page.locator('#compare-rows tr', { has: this.page.getByRole('cell', { name: label, exact: true }) }); }

  async openTray() { await this.open('Supervisor'); }

  async review(id: number) {
    await this.openTray();
    await this.row(id).getByRole('button', { name: 'Revisar' }).click();
    await expect(this.comparison).toBeVisible();
  }

  async approve(text: string, originalError = false) {
    await this.justification.fill(text);
    await this.page.locator('#resolve-form [name=originalError]').setChecked(originalError);
    return this.submitting(/\/approve$/, () => this.page.getByRole('button', { name: 'Aprobar y Confirmar Cita' }).click());
  }

  async reject(text: string) {
    await this.justification.fill(text);
    return this.submitting(/\/reject$/, () => this.page.getByRole('button', { name: 'Rechazar operación' }).click());
  }
}
