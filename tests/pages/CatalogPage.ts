import { BasePage } from './BasePage.ts';

export class CatalogPage extends BasePage {
  get entities() { return this.page.locator('#entity-list li'); }
  get paymentOptions() { return this.page.locator('#payment-form select[name=entity] option'); }

  async addEntity(name: string) {
    await this.open('Catálogo');
    await this.page.locator('#entity-form [name=name]').fill(name);
    return this.submitting(/\/api\/catalog\/entities$/, () => this.page.getByRole('button', { name: 'Agregar' }).click());
  }
}
