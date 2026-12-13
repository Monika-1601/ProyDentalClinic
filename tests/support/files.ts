// Lectura de los archivos exportados.
import type ExcelJS from 'exceljs';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';

// Carga diferida: el cargador de Playwright falla al importar exceljs (CommonJS) de forma estática.
const require = createRequire(import.meta.url);

export async function readXlsx(file: Buffer): Promise<{ rows: string[][]; cells: ExcelJS.Cell[] }> {
  const book: ExcelJS.Workbook = new (require('exceljs').Workbook)();
  await book.xlsx.load(file as any);
  const rows: string[][] = [];
  const cells: ExcelJS.Cell[] = [];
  book.worksheets[0].eachRow((row) => {
    const values: string[] = [];
    row.eachCell((cell) => { values.push(String(cell.value)); cells.push(cell); });
    rows.push(values);
  });
  return { rows, cells };
}

/** Texto de un PDF generado por pdfkit (cadenas hexadecimales WinAnsi dentro de operadores TJ). */
export function readPdf(file: Buffer): string {
  const raw = file.toString('latin1');
  const lines: string[] = [];
  for (const [, stream] of raw.matchAll(/stream\r?\n([\s\S]*?)\nendstream/g)) {
    let content: string;
    try { content = inflateSync(Buffer.from(stream, 'latin1')).toString('latin1'); } catch { continue; }
    for (const [, array] of content.matchAll(/\[([^\]]*)\]\s*TJ/g))
      lines.push([...array.matchAll(/<([0-9a-fA-F]+)>/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join(''));
  }
  return lines.join('\n');
}
