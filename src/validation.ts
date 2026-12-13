import { fail } from './errors.ts';

export const DOC_TYPES = ['DNI', 'Carnet de Extranjería', 'Pasaporte'];

/** Quita bloques script/style y etiquetas; el resto se conserva y se escapa al mostrarlo. */
export const sanitize = (v: unknown): string =>
  String(v ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .trim();

const text = (v: unknown): string => String(v ?? '').trim();

function phone(code: string, number: string): void {
  if (!/^\+[0-9]{1,3}$/.test(code)) fail('CEL-03');
  if (code === '+51') { if (!/^9[0-9]{8}$/.test(number)) fail('CEL-01'); }
  else if (!/^[0-9]{4,12}$/.test(number)) fail('CEL-02');
}

export interface Patient {
  docType: string; docNumber: string; firstName: string; lastName: string;
  phoneCode: string; phone: string; altCode: string; alt: string; email: string;
}

export function validatePatient(input: any): Patient {
  const p: Patient = {
    docType: text(input.docType), docNumber: text(input.docNumber),
    firstName: sanitize(input.firstName), lastName: sanitize(input.lastName),
    phoneCode: text(input.phoneCode) || '+51', phone: text(input.phone),
    altCode: text(input.altCode) || '+51', alt: text(input.alt),
    email: text(input.email),
  };
  if (!DOC_TYPES.includes(p.docType)) fail('DOC-01');
  if (p.docType === 'DNI') { if (!/^[0-9]{8}$/.test(p.docNumber)) fail('DOC-02'); }
  else if (!/^[A-Za-z0-9]{1,12}$/.test(p.docNumber)) fail('DOC-03');
  if (!p.firstName || !p.lastName) fail('NOM-01');
  phone(p.phoneCode, p.phone);
  phone(p.altCode, p.alt);
  if (p.phoneCode === p.altCode && p.phone === p.alt) fail('CEL-04');
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(p.email)) fail('MAIL-01');
  return p;
}

/** Devuelve el monto en céntimos. */
export function parseAmount(v: unknown): number {
  const s = text(v);
  if (!/^[0-9]+(\.[0-9]{1,2})?$/.test(s)) fail('PAG-04');
  const cents = Math.round(Number(s) * 100);
  if (cents <= 0 || cents > 9_999_999) fail('PAG-04');
  return cents;
}
