import { db, transaction } from './db.ts';
import { AppError, fail, message } from './errors.ts';
import { HOUR, now, parseLima, formatLima, dateLima } from './clock.ts';
import { validatePatient, parseAmount, sanitize } from './validation.ts';
import { notify, channelStatus, code } from './notifications.ts';

export const ST = {
  scheduled: 'Programada',
  pending: 'Pendiente de Aprobación (Op. Duplicada)',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
};
export const REASONS = ['Reprogramación de Cita', 'Indisponibilidad Paciente', 'Indisponibilidad Odontólogo', 'Error en la programación', 'Otro'];

export interface User { username: string; role: string }
export interface Result { status: number; body: any }

const one = (sql: string, ...args: any[]): any => db.prepare(sql).get(...args);
const all = (sql: string, ...args: any[]): any[] => db.prepare(sql).all(...args);
const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);

function audit(user: string, action: string, id: number, previous: string, next: string, detail = ''): void {
  run('INSERT INTO audit (at, user, action, appointment_id, previous, next, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    now(), user, action, id, previous, next, detail);
}

const internalNotice = (id: number, text: string) => run('INSERT INTO inbox (appointment_id, message, at) VALUES (?, ?, ?)', id, text, now());

/** RF-20: cancela las pendientes con 24 h cumplidas. Se llama en línea y desde el proceso periódico (N-08). */
export function sweep(): number {
  const expired = all('SELECT * FROM appointments WHERE status = ? AND pending_at <= ?', ST.pending, now() - 24 * HOUR);
  for (const a of expired) {
    transaction(() => {
      run(`UPDATE appointments SET status = ?, reason = 'Duplicidad', released = 'Liberada', refund = 'Sin devolución de dinero', cancelled_at = ? WHERE id = ?`,
        ST.cancelled, now(), a.id);
      run(`UPDATE incidents SET status = 'Cancelada automática' WHERE appointment_id = ? AND status = 'Pendiente'`, a.id);
      audit('SISTEMA', 'CANCELACION_AUTOMATICA', a.id, ST.pending, ST.cancelled, 'Duplicidad · Sin devolución de dinero');
      internalNotice(a.id, `La cita ${code(a.id)} se canceló automáticamente por duplicidad.`);
    });
  }
  return expired.length;
}

// ---------- Fichas (RF-01, RF-02) ----------

const patientView = (p: any) => ({
  id: p.id, code: `P-${String(p.id).padStart(4, '0')}`, docType: p.doc_type, docNumber: p.doc_number,
  firstName: p.first_name, lastName: p.last_name, phoneCode: p.phone_code, phone: p.phone,
  altCode: p.alt_code, alt: p.alt, email: p.email,
});

export function createPatient(input: any): Result {
  const p = validatePatient(input);
  if (one('SELECT 1 FROM patients WHERE doc_type = ? AND doc_number = ?', p.docType, p.docNumber)) fail('DOC-04');
  const { lastInsertRowid } = run(`INSERT INTO patients (doc_type, doc_number, first_name, last_name, phone_code, phone, alt_code, alt, email)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, p.docType, p.docNumber, p.firstName, p.lastName, p.phoneCode, p.phone, p.altCode, p.alt, p.email);
  return { status: 201, body: findPatientById(Number(lastInsertRowid)) };
}

const findPatientById = (id: number) => patientView(one('SELECT * FROM patients WHERE id = ?', id));

export function searchPatient(docType: string, docNumber: string): Result {
  const p = one('SELECT * FROM patients WHERE doc_type = ? AND doc_number = ?', docType, docNumber);
  if (!p) fail('PAC-01');
  return { status: 200, body: patientView(p) };
}

// ---------- Agenda (RF-03, RF-04, RF-19, RF-22) ----------

export function view(id: number): any {
  const a = one(`SELECT a.*, p.doc_type, p.doc_number, p.first_name, p.last_name, d.name AS dentist, r.name AS room
    FROM appointments a JOIN patients p ON p.id = a.patient_id JOIN dentists d ON d.id = a.dentist_id
    JOIN rooms r ON r.id = a.room_id WHERE a.id = ?`, id);
  if (!a) fail('GEN-404');
  const y = one('SELECT * FROM payments WHERE appointment_id = ? ORDER BY id DESC', id);
  return {
    id: a.id, code: code(a.id), status: a.status, start: formatLima(a.start).slice(0, 16),
    patient: `${a.first_name} ${a.last_name}`, patientId: a.patient_id, docType: a.doc_type, docNumber: a.doc_number,
    dentist: a.dentist, dentistId: a.dentist_id, room: a.room, roomId: a.room_id,
    phone: `${a.phone_code}${a.phone}`, email: a.email, createdBy: a.created_by, createdAt: formatLima(a.created_at),
    overdue: a.status === ST.scheduled && now() >= a.programmed_at + 24 * HOUR,
    reason: a.reason, reasonDetail: a.reason_detail, released: a.released, refund: a.refund,
    observation: a.observation, resends: a.resends, channels: channelStatus(a.id),
    payment: y ? {
      entity: y.entity, operation: y.operation, amount: (y.cents / 100).toFixed(2), paidAt: formatLima(y.paid_at).slice(0, 16),
      annulled: !!y.annulled, transferred: !!y.transferred,
    } : null,
  };
}

export const listAppointments = (): Result => ({ status: 200, body: all('SELECT id FROM appointments ORDER BY start, id').map((r) => view(r.id)) });

interface Slot { patientId: number; dentistId: string; roomId: string; start: number }

function checkSlot(slot: Slot, ignoreId = 0): void {
  if (Number.isNaN(slot.start) || !one('SELECT 1 FROM dentists WHERE id = ?', slot.dentistId) || !one('SELECT 1 FROM rooms WHERE id = ?', slot.roomId)) fail('GEN-400');
  if (slot.start <= now()) fail('HOR-03');
  const days = (Date.parse(dateLima(slot.start)) - Date.parse(dateLima(now()))) / (24 * HOUR);
  if (days > 365) fail('HOR-06');
  const clash = (column: string, value: any) => one(
    `SELECT 1 FROM appointments WHERE ${column} = ? AND id <> ? AND status <> ? AND start > ? AND start < ?`,
    value, ignoreId, ST.cancelled, slot.start - HOUR, slot.start + HOUR);
  if (clash('dentist_id', slot.dentistId)) fail('HOR-01');
  if (clash('room_id', slot.roomId)) fail('HOR-02');
  if (clash('patient_id', slot.patientId)) fail('HOR-05');
  if (slot.start % HOUR !== 0) fail('HOR-04');
}

function replay(key: string | undefined): number | null {
  if (!key) return null;
  return one('SELECT appointment_id FROM idempotency WHERE key = ?', key)?.appointment_id ?? null;
}
const remember = (key: string | undefined, id: number) => { if (key) run('INSERT INTO idempotency VALUES (?, ?)', key, id); };

function insertAppointment(slot: Slot, contact: any, status: string, user: User, from: number | null = null): number {
  const { lastInsertRowid } = run(`INSERT INTO appointments (patient_id, dentist_id, room_id, start, status, phone_code, phone, email,
      programmed_at, created_at, created_by, rescheduled_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    slot.patientId, slot.dentistId, slot.roomId, slot.start, status, contact.phone_code, contact.phone, contact.email, now(), now(), user.username, from);
  return Number(lastInsertRowid);
}

export function createAppointment(input: any, user: User): Result {
  sweep();
  return transaction(() => {
    const previous = replay(input.idempotency_key);
    if (previous) return { status: 200, body: view(previous) };
    const p = one('SELECT * FROM patients WHERE doc_type = ? AND doc_number = ?', input.docType || 'DNI', String(input.docNumber ?? '').trim());
    if (!p) fail('PAC-01');
    const slot: Slot = { patientId: p.id, dentistId: input.dentistId, roomId: input.roomId, start: parseLima(`${input.date} ${input.time}`) };
    checkSlot(slot);
    // Copia de los datos de contacto (S-11): editarlos aquí no cambia la ficha.
    const contact = { phone_code: p.phone_code, phone: String(input.phone || p.phone), email: String(input.email || p.email) };
    const id = insertAppointment(slot, contact, ST.scheduled, user);
    remember(input.idempotency_key, id);
    return { status: 201, body: view(id) };
  });
}

const load = (id: number): any => one('SELECT * FROM appointments WHERE id = ?', id) ?? fail('GEN-404');

// ---------- Pago, confirmación y duplicidad (RF-06, RF-07, RF-21) ----------

const assertSameDay = (a: any) => { if (dateLima(now()) > dateLima(a.start)) fail('CON-01'); };

export function confirm(id: number, input: any, user: User): Result {
  sweep();
  const outcome = transaction(() => {
    const previous = replay(input.idempotency_key);
    if (previous) return { replayed: true, id: previous };
    const a = load(id);
    if (a.status !== ST.scheduled) fail('EST-01');
    assertSameDay(a);
    const entity = String(input.entity ?? '').trim();
    const operation = String(input.operation ?? '');
    if (!entity && !operation && !String(input.amount ?? '')) fail('PAG-01');
    if (!one('SELECT 1 FROM entities WHERE name = ? AND active = 1', entity)) fail('PAG-02');
    if (!/^[A-Za-z0-9]+$/.test(operation)) fail('PAG-03');
    const cents = parseAmount(input.amount);
    const paidAt = parseLima(input.paidAt);
    if (Number.isNaN(paidAt) || paidAt > now() || paidAt >= a.start) fail('PAG-05');
    if (input.fullPayment !== true) fail('PAG-06');

    const key = operation.toUpperCase();
    const original = one(`SELECT y.appointment_id AS id FROM payments y JOIN appointments a ON a.id = y.appointment_id
      WHERE y.entity = ? AND y.operation_key = ? AND y.annulled = 0 AND y.appointment_id <> ? AND a.status IN (?, ?, ?) ORDER BY y.id`,
      entity, key, id, ST.confirmed, ST.pending, ST.cancelled);
    run('INSERT INTO payments (appointment_id, entity, operation, operation_key, cents, paid_at) VALUES (?, ?, ?, ?, ?, ?)',
      id, entity, operation, key, cents, paidAt);
    remember(input.idempotency_key, id);
    if (original) {
      run('UPDATE appointments SET status = ?, pending_at = ? WHERE id = ?', ST.pending, now(), id);
      run(`INSERT INTO incidents (appointment_id, original_id, entity, operation, status, created_at) VALUES (?, ?, ?, ?, 'Pendiente', ?)`,
        id, original.id, entity, operation, now());
      audit(user.username, 'DUPLICIDAD_DETECTADA', id, ST.scheduled, ST.pending, `${entity} · cita original ${code(original.id)}`);
      return { duplicated: true, id };
    }
    run('UPDATE appointments SET status = ? WHERE id = ?', ST.confirmed, id);
    audit(user.username, 'CONFIRMACION', id, ST.scheduled, ST.confirmed);
    return { duplicated: false, id };
  });
  if (outcome.duplicated === false) notify(outcome.id, 'CONFIRMACION');
  const appointment = view(outcome.id);
  if (appointment.status === ST.pending) return { status: 202, body: { code: 'DUP-01', message: message('DUP-01'), appointment } };
  return { status: 200, body: { appointment } };
}

// ---------- Resolución del Supervisor (RF-08 a RF-10) ----------

const dueLabel = (pendingAt: number) => (pendingAt + 24 * HOUR - now() <= 4 * HOUR ? 'Por vencer' : 'Normal');

export function pendingList(): Result {
  sweep();
  const rows = all('SELECT id, pending_at FROM appointments WHERE status = ? ORDER BY pending_at', ST.pending);
  return { status: 200, body: rows.map((r) => ({ ...view(r.id), indicator: dueLabel(r.pending_at) })) };
}

export function comparison(id: number): Result {
  sweep();
  const incident = one('SELECT * FROM incidents WHERE appointment_id = ? ORDER BY id DESC', id);
  if (!incident) fail('GEN-404');
  const a = load(id);
  return {
    status: 200,
    body: {
      original: view(incident.original_id), duplicate: view(id), incidentStatus: incident.status,
      indicator: a.status === ST.pending ? dueLabel(a.pending_at) : null,
    },
  };
}

/** Valida que la solicitud siga abierta y que el sustento sea correcto. */
function openRequest(id: number, justification: unknown): { a: any; text: string } {
  const a = load(id);
  if (a.status === ST.cancelled && a.reason === 'Duplicidad') fail('SUP-04');
  if (a.status !== ST.pending) fail('SUP-03');
  const text = String(justification ?? '').trim();
  if (text.length < 10 || text.length > 500) fail('SUP-01');
  return { a, text };
}

export function approve(id: number, input: any, user: User): Result {
  sweep();
  transaction(() => {
    const { a, text } = openRequest(id, input.justification);
    assertSameDay(a);
    const incident = one(`SELECT * FROM incidents WHERE appointment_id = ? AND status = 'Pendiente'`, id);
    if (input.originalError === true) run('UPDATE appointments SET observation = ? WHERE id = ?', text, incident.original_id);
    run('UPDATE appointments SET status = ? WHERE id = ?', ST.confirmed, id);
    run(`UPDATE incidents SET status = 'Aprobado', supervisor = ?, justification = ? WHERE id = ?`, user.username, text, incident.id);
    audit(user.username, 'APROBACION', id, ST.pending, ST.confirmed, text);
  });
  notify(id, 'CONFIRMACION');
  return { status: 200, body: { appointment: view(id) } };
}

export function reject(id: number, input: any, user: User): Result {
  sweep();
  transaction(() => {
    const { text } = openRequest(id, input.justification);
    run('UPDATE payments SET annulled = 1 WHERE appointment_id = ?', id);
    run('UPDATE appointments SET status = ?, programmed_at = ?, pending_at = NULL WHERE id = ?', ST.scheduled, now(), id);
    run(`UPDATE incidents SET status = 'Rechazado', supervisor = ?, justification = ? WHERE appointment_id = ? AND status = 'Pendiente'`, user.username, text, id);
    audit(user.username, 'RECHAZO', id, ST.pending, ST.scheduled, text);
    internalNotice(id, `Se rechazó la operación de la cita ${code(id)}: ${text}`);
  });
  return { status: 200, body: { appointment: view(id) } };
}

// ---------- Cancelación y reprogramación (RF-16 a RF-18) ----------

export function cancel(id: number, input: any, user: User): Result {
  sweep();
  const outcome = transaction(() => {
    const a = load(id);
    if (a.status === ST.cancelled) fail('CAN-03');
    const reason = String(input.reason ?? '');
    if (reason === 'Duplicidad') fail('CAN-04');
    if (!REASONS.includes(reason)) fail('CAN-01');
    const detail = reason === 'Otro' ? sanitize(input.detail) : null;
    if (reason === 'Otro' && (detail!.length < 5 || detail!.length > 200)) fail('CAN-02');

    const rescheduling = reason === 'Reprogramación de Cita';
    let next: number | null = null;
    if (rescheduling) {
      if (!input.date || !input.time) fail('CAN-05');
      const slot: Slot = {
        patientId: a.patient_id, dentistId: input.dentistId || a.dentist_id, roomId: input.roomId || a.room_id,
        start: parseLima(`${input.date} ${input.time}`),
      };
      checkSlot(slot, a.id);
      // El pago validado se traslada y no se evalúa como duplicado (S-01, N-01).
      const transfers = a.status === ST.confirmed;
      next = insertAppointment(slot, a, transfers ? ST.confirmed : ST.scheduled, user, a.id);
      if (transfers) {
        run(`INSERT INTO payments (appointment_id, entity, operation, operation_key, cents, paid_at, transferred)
          SELECT ?, entity, operation, operation_key, cents, paid_at, 1 FROM payments WHERE appointment_id = ? AND annulled = 0`, next, a.id);
        audit(user.username, 'PAGO_TRASLADADO', next, '', ST.confirmed, `desde ${code(a.id)}`);
      }
    }
    const refund = !rescheduling && a.status === ST.confirmed && a.start - now() >= 48 * HOUR
      ? 'Con devolución de dinero' : 'Sin devolución de dinero';
    const released = rescheduling ? 'Reprogramada' : 'Liberada';
    run('UPDATE appointments SET status = ?, reason = ?, reason_detail = ?, released = ?, refund = ?, cancelled_at = ? WHERE id = ?',
      ST.cancelled, reason, detail, released, refund, now(), id);
    run(`UPDATE incidents SET status = 'Cancelada manual' WHERE appointment_id = ? AND status = 'Pendiente'`, id);
    audit(user.username, 'CANCELACION', id, a.status, ST.cancelled, `${reason}${detail ? `: ${detail}` : ''} · ${released} · ${refund}`);
    return { next, refund };
  });
  if (outcome.refund === 'Con devolución de dinero') notify(id, 'DEVOLUCION');
  const rescheduled = outcome.next ? view(outcome.next) : null;
  if (rescheduled?.status === ST.confirmed) notify(rescheduled.id, 'CONFIRMACION');
  return { status: 200, body: { appointment: view(id), rescheduled: outcome.next ? view(outcome.next) : null } };
}

// ---------- Reenvío y aviso (RF-12, RF-19) ----------

export function resend(id: number, input: any, user: User): Result {
  const key = input.idempotency_key;
  if (replay(key)) return { status: 200, body: { appointment: view(id) } };
  transaction(() => {
    const a = load(id);
    if (a.status !== ST.confirmed) fail('EST-01');
    if (a.resends >= 3) fail('NOT-01');
    run('UPDATE appointments SET resends = resends + 1 WHERE id = ?', id);
    audit(user.username, 'REENVIO', id, a.status, a.status);
    remember(key, id);
  });
  notify(id, 'CONFIRMACION');
  return { status: 200, body: { appointment: view(id) } };
}

export function overdueNotice(id: number, user: User): Result {
  const appointment = view(id);
  if (!appointment.overdue) throw new AppError('EST-01');
  notify(id, 'PLAZO');
  audit(user.username, 'AVISO_PLAZO', id, appointment.status, appointment.status);
  return { status: 200, body: { appointment } };
}

// ---------- Catálogo (RF-05) ----------

export const catalog = (): Result => ({
  status: 200,
  body: {
    entities: all('SELECT name FROM entities WHERE active = 1 ORDER BY rowid').map((r) => r.name),
    dentists: all('SELECT * FROM dentists ORDER BY id'), rooms: all('SELECT * FROM rooms ORDER BY id'), reasons: REASONS,
  },
});

export function saveEntity(input: any): Result {
  const name = sanitize(input.name);
  if (!name) fail('PAG-02');
  run('INSERT INTO entities (name, active) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET active = excluded.active', name, input.active === false ? 0 : 1);
  return { status: 201, body: catalog().body };
}
