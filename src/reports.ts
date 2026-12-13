// Reportes y exportación (RF-13 a RF-15).
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { db } from './db.ts';
import { fail } from './errors.ts';
import { now, parseLima, formatLima, dateLima, HOUR } from './clock.ts';
import { code } from './notifications.ts';
import { sweep, ST } from './services.ts';

export interface Report {
  title: string; from: string; to: string; columns: string[]; rows: string[][];
  totals: [string, string][]; ranking?: [string, number][];
}

function range(query: URLSearchParams): { from: string; to: string; start: number; end: number } {
  const today = dateLima(now());
  const month = today.slice(0, 7);
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const from = query.get('from') || `${month}-01`;
  const to = query.get('to') || `${month}-${lastDay}`;
  const start = parseLima(`${from} 00:00`);
  const last = parseLima(`${to} 00:00`);
  if (Number.isNaN(start) || Number.isNaN(last)) fail('GEN-400');
  if (start > last) fail('REP-02');
  const limit = parseLima(`${Number(from.slice(0, 4)) + 1}${from.slice(4)} 00:00`);
  if (last >= (Number.isNaN(limit) ? start + 366 * 24 * HOUR : limit)) fail('REP-01');
  return { from, to, start, end: last + 24 * HOUR };
}

const money = (cents: number) => (cents / 100).toFixed(2);
const at = (ms: number) => formatLima(ms).slice(0, 16);

export function report(type: string, query: URLSearchParams): Report {
  sweep();
  const { from, to, start, end } = range(query);
  const base = `SELECT a.*, p.first_name || ' ' || p.last_name AS patient, d.name AS dentist, y.cents
    FROM appointments a JOIN patients p ON p.id = a.patient_id JOIN dentists d ON d.id = a.dentist_id
    LEFT JOIN payments y ON y.appointment_id = a.id AND y.annulled = 0
    WHERE a.status = ? AND a.start >= ? AND a.start < ? ORDER BY a.start, a.id`;

  if (type === 'confirmed') {
    const rows: any[] = db.prepare(base).all(ST.confirmed, start, end);
    return {
      title: 'Citas Confirmadas', from, to, columns: ['Cita', 'Paciente', 'Fecha y hora', 'Odontólogo', 'Monto (PEN)'],
      rows: rows.map((r) => [code(r.id), r.patient, at(r.start), r.dentist, money(r.cents ?? 0)]),
      totals: [['Cantidad', String(rows.length)], ['Suma de montos (PEN)', money(rows.reduce((s, r) => s + (r.cents ?? 0), 0))]],
    };
  }
  if (type === 'cancelled') {
    const rows: any[] = db.prepare(base).all(ST.cancelled, start, end);
    const count = new Map<string, number>();
    for (const r of rows) count.set(r.reason, (count.get(r.reason) ?? 0) + 1);
    return {
      title: 'Citas Canceladas', from, to, columns: ['Cita', 'Paciente', 'Fecha y hora', 'Motivo', 'Detalle', 'Marca', 'Devolución'],
      rows: rows.map((r) => [code(r.id), r.patient, at(r.start), r.reason, r.reason_detail ?? '', r.released, r.refund]),
      totals: [['Cantidad', String(rows.length)]],
      ranking: [...count].sort((a, b) => b[1] - a[1]),
    };
  }
  if (type === 'incidents') {
    const entity = query.get('entity') || '';
    const rows: any[] = db.prepare(`SELECT * FROM incidents WHERE created_at >= ? AND created_at < ? AND (? = '' OR entity = ?) ORDER BY id`)
      .all(start, end, entity, entity);
    return {
      title: 'Incidencias por Duplicidad', from, to,
      columns: ['Fecha', 'Entidad', 'N° de operación', 'Cita original', 'Cita duplicada', 'Estado', 'Supervisor', 'Sustento'],
      rows: rows.map((r) => [at(r.created_at), r.entity, r.operation, code(r.original_id), code(r.appointment_id), r.status, r.supervisor ?? '', r.justification ?? '']),
      totals: [['Cantidad', String(rows.length)]],
    };
  }
  fail('GEN-404');
}

const EMPTY = 'Sin registros para el período seleccionado';

export async function toXlsx(r: Report): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Reporte');
  sheet.addRow([r.title]);
  sheet.addRow([`Período: ${r.from} a ${r.to}`]);
  sheet.addRow(r.columns).font = { bold: true };
  // Los valores se escriben como texto, nunca como fórmula (RNF-10).
  for (const row of r.rows) sheet.addRow(row);
  if (!r.rows.length) sheet.addRow([EMPTY]);
  for (const total of r.totals) sheet.addRow(total);
  if (r.ranking?.length) { sheet.addRow(['Ranking de motivos']); for (const item of r.ranking) sheet.addRow(item); }
  sheet.columns.forEach((column) => { column.width = 24; });
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function toPdf(r: Report): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.fontSize(14).text(r.title);
    doc.fontSize(8).text(`Período: ${r.from} a ${r.to}`).moveDown();
    doc.text(r.columns.join(' | '));
    for (const row of r.rows) doc.text(row.join(' | '));
    if (!r.rows.length) doc.text(EMPTY);
    doc.moveDown();
    for (const [label, value] of r.totals) doc.text(`${label}: ${value}`);
    if (r.ranking?.length) { doc.text('Ranking de motivos'); for (const [reason, n] of r.ranking) doc.text(`${reason}: ${n}`); }
    doc.end();
  });
}
