// Canales simulados (I-01). El envío ocurre después de guardar la cita: un fallo nunca la revierte (RNF-06).
import { db } from './db.ts';
import { now, formatLima } from './clock.ts';

export type Mode = 'ok' | 'timeout' | 'error';
export const channelMode: Record<'email' | 'whatsapp', Mode> = { email: 'ok', whatsapp: 'ok' };

const mask = (operation: string): string => `******${operation.slice(-4)}`;

export function voucher(id: number): string {
  const a: any = db.prepare(`SELECT a.*, p.first_name, p.last_name, d.name AS dentist, r.name AS room, y.cents, y.operation
    FROM appointments a JOIN patients p ON p.id = a.patient_id JOIN dentists d ON d.id = a.dentist_id
    JOIN rooms r ON r.id = a.room_id LEFT JOIN payments y ON y.appointment_id = a.id AND y.annulled = 0
    WHERE a.id = ?`).get(id);
  return [
    `Cita N° ${code(id)}`, `Paciente: ${a.first_name} ${a.last_name}`, `Fecha y hora: ${formatLima(a.start).slice(0, 16)}`,
    `Odontólogo: ${a.dentist}`, `Consultorio: ${a.room}`,
    ...(a.cents != null ? [`Monto: S/ ${(a.cents / 100).toFixed(2)}`, `N° de operación: ${mask(a.operation)}`] : []),
  ].join('\n');
}

export const code = (id: number): string => `C-${String(id).padStart(4, '0')}`;

export function notify(id: number, kind: 'CONFIRMACION' | 'PLAZO' | 'DEVOLUCION'): void {
  const a: any = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  const body = kind === 'CONFIRMACION' ? voucher(id)
    : kind === 'PLAZO' ? `${voucher(id)}\nEl plazo de 24 h para confirmar su cita venció.`
    : `${voucher(id)}\nSu cita fue cancelada. Procede la devolución del dinero.`;
  const targets = { email: a.email, whatsapp: `${a.phone_code}${a.phone}` };
  for (const channel of ['email', 'whatsapp'] as const) {
    db.prepare('INSERT INTO outbox (appointment_id, kind, channel, recipient, body, status, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, kind, channel, targets[channel], body, channelMode[channel] === 'ok' ? 'ENVIADO' : 'FALLIDO', now());
  }
}

/** Último estado de envío de la confirmación por canal. */
export function channelStatus(id: number): Record<string, string> {
  const rows: any[] = db.prepare(`SELECT channel, status FROM outbox WHERE appointment_id = ? AND kind = 'CONFIRMACION' ORDER BY id`).all(id);
  return Object.fromEntries(rows.map((r) => [r.channel, r.status]));
}
