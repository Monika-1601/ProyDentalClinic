import { readFile } from 'node:fs/promises';
import { BasePage } from './BasePage.ts';

export type ReportName = 'Citas Confirmadas' | 'Citas Canceladas' | 'Incidencias por Duplicidad';
export type Filters = { from?: string; to?: string; entity?: string };

export class ReportsPage extends BasePage {
  get form() { return this.page.locator('#report-form'); }
  get rows() { return this.page.locator('#report-rows tr'); }
  get totals() { return this.page.locator('#report-totals'); }
  get ranking() { return this.page.locator('#report-ranking li'); }

  private async choose(name: ReportName, filters: Filters) {
    await this.open('Reportes');
    await this.form.locator('[name=type]').selectOption({ label: name });
    if (filters.from) await this.form.locator('[name=from]').fill(filters.from);
    if (filters.to) await this.form.locator('[name=to]').fill(filters.to);
    if (filters.entity) await this.form.locator('[name=entity]').selectOption(filters.entity);
  }

  async query(name: ReportName, filters: Filters = {}) {
    await this.choose(name, filters);
    const waiting = this.page.waitForResponse(/\/api\/reports\//);
    await this.form.getByRole('button', { name: 'Consultar' }).click();
    const response = await waiting;
    return { status: response.status(), body: await response.json() };
  }

  async export(name: ReportName, format: 'Excel' | 'PDF', filters: Filters = {}): Promise<Buffer> {
    await this.choose(name, filters);
    const download = this.page.waitForEvent('download');
    await this.form.getByRole('button', { name: `Exportar ${format}` }).click();
    return readFile(await (await download).path());
  }
}
