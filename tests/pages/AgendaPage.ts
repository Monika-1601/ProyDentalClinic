import { expect } from '@playwright/test';
import { BasePage } from './BasePage.ts';
import { PAC_A, SLOT, PAYMENT, type Booking, type Payment } from '../data/masters.ts';

export class AgendaPage extends BasePage {
  get bookingForm() { return this.page.locator('#appointment-form'); }
  get bookButton() { return this.bookingForm.getByRole('button', { name: 'Programar cita' }); }
  get paymentForm() { return this.page.locator('#payment-form'); }
  get payButton() { return this.paymentForm.getByRole('button', { name: 'Guardar y Confirmar' }); }
  get cancelForm() { return this.page.locator('#cancel-form'); }
  get status() { return this.page.locator('#detail-status'); }
  get overdue() { return this.page.locator('#detail-overdue'); }
  get marks() { return this.page.locator('#detail-marks'); }
  get channels() { return this.page.locator('#detail-channels'); }
  get observation() { return this.page.locator('#detail-observation'); }
  get notices() { return this.page.locator('#inbox li'); }
  get resendButton() { return this.page.locator('#resend'); }
  get noticeButton() { return this.page.locator('#notice'); }

  async fillBooking(b: Booking = {}) {
    const data = { ...SLOT, patient: PAC_A, ...b };
    await this.open('Agenda');
    await this.bookingForm.locator('[name=docType]').selectOption(data.patient.docType);
    await this.bookingForm.locator('[name=docNumber]').fill(data.patient.docNumber);
    await this.bookingForm.locator('[name=dentistId]').selectOption(data.dentistId);
    await this.bookingForm.locator('[name=roomId]').selectOption(data.roomId);
    await this.bookingForm.locator('[name=date]').fill(data.date);
    await this.bookingForm.locator('[name=time]').fill(data.time);
  }

  async book(b: Booking = {}) {
    await this.fillBooking(b);
    return this.submitting(/\/api\/appointments$/, () => this.bookButton.click());
  }

  async openDetail(id: number) {
    await this.open('Agenda');
    await this.page.locator(`#appointments tr[data-id="${id}"]`).getByRole('button', { name: 'Ver' }).click();
    await expect(this.page.locator('#detail-title')).toContainText(`C-${String(id).padStart(4, '0')}`);
  }

  async fillPayment(p: Payment = {}) {
    const data = { ...PAYMENT, ...p };
    await this.paymentForm.locator('[name=entity]').selectOption(data.entity);
    await this.paymentForm.locator('[name=operation]').fill(data.operation);
    await this.paymentForm.locator('[name=amount]').fill(data.amount);
    await this.paymentForm.locator('[name=paidAt]').fill(data.paidAt);
    await this.paymentForm.locator('[name=fullPayment]').setChecked(data.fullPayment);
  }

  async pay(p: Payment = {}) {
    await this.fillPayment(p);
    return this.submitPayment();
  }

  submitPayment() {
    return this.submitting(/\/confirm$/, () => this.payButton.click());
  }

  async cancel(reason: string, options: { detail?: string; date?: string; time?: string } = {}) {
    await this.cancelForm.locator('[name=reason]').selectOption(reason);
    if (options.detail !== undefined) await this.cancelForm.locator('[name=detail]').fill(options.detail);
    if (options.date) await this.cancelForm.locator('[name=date]').fill(options.date);
    if (options.time) await this.cancelForm.locator('[name=time]').fill(options.time);
    return this.submitting(/\/cancel$/, () => this.cancelForm.getByRole('button', { name: 'Cancelar cita' }).click());
  }

  resend() { return this.submitting(/\/resend$/, () => this.resendButton.click()); }
  sendNotice() { return this.submitting(/\/notice$/, () => this.noticeButton.click()); }
}
