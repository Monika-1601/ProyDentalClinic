// Cliente API: prepara precondiciones y cubre lo que la UI no permite (concurrencia, manipulación, reloj).
import { expect, type APIRequestContext } from '@playwright/test';
import { PASSWORD, SLOT, PAYMENT, PAC_A, PAC_B, type Booking, type Payment, type PatientData } from '../data/masters.ts';

export type Res = { status: number; body: any };

export class Api {
  private tokens = new Map<string, string>();
  private readonly http: APIRequestContext;

  constructor(http: APIRequestContext) { this.http = http; }

  async call(method: string, url: string, data?: unknown, user: string | null = 'rec1'): Promise<Res> {
    const headers = user ? { authorization: `Bearer ${await this.token(user)}` } : {};
    const response = await this.http.fetch(url, { method, data: data as any, headers });
    return { status: response.status(), body: await response.json() };
  }

  async token(user: string): Promise<string> {
    if (!this.tokens.has(user)) {
      const response = await this.http.post('/api/login', { data: { username: user, password: PASSWORD } });
      expect(response.status(), `login ${user}`).toBe(200);
      this.tokens.set(user, (await response.json()).token);
    }
    return this.tokens.get(user)!;
  }

  private async test(action: string, data: unknown = {}): Promise<any> {
    const response = await this.http.post(`/__test__/${action}`, { data: data as any });
    expect(response.ok(), action).toBeTruthy();
    return response.json();
  }

  async reset(now?: string) { this.tokens.clear(); await this.test('reset', { now }); }
  clock(now: string, keepSessions = true) { return this.test('clock', { now, keepSessions }); }
  channels(modes: { email?: string; whatsapp?: string }) { return this.test('channels', modes); }
  job(enabled: boolean) { return this.test('job', { enabled }); }
  runJob() { return this.test('run-job'); }
  bulk(count: number) { return this.test('bulk', { count }); }

  async table(name: 'outbox' | 'audit' | 'inbox' | 'payments' | 'patients' | 'incidents'): Promise<any[]> {
    return (await this.http.get(`/__test__/${name}`)).json();
  }

  async patient(p: PatientData): Promise<void> {
    const r = await this.call('POST', '/api/patients', p);
    if (r.body.code !== 'DOC-04') expect(r.status, `ficha ${p.docNumber}`).toBe(201);
  }

  bookingData(b: Booking = {}) {
    const p = b.patient ?? PAC_A;
    return { ...SLOT, ...b, patient: undefined, docType: p.docType, docNumber: p.docNumber };
  }

  async book(b: Booking = {}): Promise<any> {
    await this.patient(b.patient ?? PAC_A);
    const r = await this.call('POST', '/api/appointments', this.bookingData(b));
    expect(r.status, `programar: ${r.body.code}`).toBe(201);
    return r.body;
  }

  pay(id: number, payment: Payment = {}, user = 'rec1', key?: string): Promise<Res> {
    return this.call('POST', `/api/appointments/${id}/confirm`, { ...PAYMENT, ...payment, idempotency_key: key }, user);
  }

  async confirmed(b: Booking = {}, payment: Payment = {}): Promise<any> {
    const appointment = await this.book(b);
    const r = await this.pay(appointment.id, payment);
    expect(r.status, `confirmar: ${r.body.code}`).toBe(200);
    return r.body.appointment;
  }

  /** Cita original confirmada (PAC-A) y cita nueva (PAC-B) pendiente por operación duplicada. */
  async duplicated(payment: Payment = { entity: 'Plin', operation: '987654' }, slot: Booking = {}): Promise<{ original: any; pending: any }> {
    const original = await this.confirmed({ time: '12:00' }, payment);
    const second = await this.book({ patient: PAC_B, ...slot });
    const r = await this.pay(second.id, payment);
    expect(r.status).toBe(202);
    return { original, pending: r.body.appointment };
  }

  async get(id: number): Promise<any> { return (await this.call('GET', `/api/appointments/${id}`)).body; }
  async list(): Promise<any[]> { return (await this.call('GET', '/api/appointments')).body; }
  cancel(id: number, data: object, user = 'rec1') { return this.call('POST', `/api/appointments/${id}/cancel`, data, user); }
  approve(id: number, data: object = { justification: 'Pago real validado por voucher' }, user = 'sup1') {
    return this.call('POST', `/api/supervisor/duplicates/${id}/approve`, data, user);
  }
  reject(id: number, justification: string, user = 'sup1') {
    return this.call('POST', `/api/supervisor/duplicates/${id}/reject`, { justification }, user);
  }
}
