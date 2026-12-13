// Reloj inyectable. Perú no usa horario de verano: America/Lima es siempre UTC-5.
const OFFSET = 5 * 3_600_000;
let frozen: number | null = null;

export const HOUR = 3_600_000;
export const now = (): number => frozen ?? Date.now();
export const freeze = (ms: number | null): void => { frozen = ms; };

/** 'YYYY-MM-DD HH:mm[:ss]' en hora de Lima, o ISO con zona, a epoch ms. NaN si es inválido. */
export function parseLima(value: string): number {
  const v = String(value ?? '').trim();
  if (/(Z|[+-]\d{2}:\d{2})$/.test(v)) return Date.parse(v);
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?$/.exec(v);
  if (!m) return NaN;
  const utc = Date.parse(`${m[1]}T${m[2]}${m[3] ?? ':00'}Z`);
  // Rechaza fechas inexistentes como 2027-02-29.
  if (Number.isNaN(utc) || new Date(utc).toISOString().slice(0, 10) !== m[1]) return NaN;
  return utc + OFFSET;
}

export const formatLima = (ms: number): string => new Date(ms - OFFSET).toISOString().slice(0, 19).replace('T', ' ');
export const dateLima = (ms: number): string => formatLima(ms).slice(0, 10);
