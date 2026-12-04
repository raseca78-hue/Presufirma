/**
 * Intenta leer el importe total de un presupuesto en PDF, para no tener que escribirlo a mano.
 * Es solo una sugerencia: la empresa la ve y la puede corregir antes de enviar.
 */

/** Importes con dos decimales en formato español: 12.500,00 · 980,5 no (faltan decimales) · 21,00 % no. */
const AMOUNT_RE = /(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})(?![\d%]|\s*%)/g;

function amountsIn(line: string): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(AMOUNT_RE)) {
    const cents = Number(m[1].replace(/\./g, '')) * 100 + Number(m[2]);
    if (Number.isSafeInteger(cents) && cents > 0) out.push(cents);
  }
  return out;
}

/**
 * Busca las líneas que hablan de «total» (no «subtotal») y se queda con el importe mayor:
 * el total final siempre es mayor que la base, el IVA o los totales de cada capítulo.
 * Si la línea del «total» no trae importe, mira la siguiente (tablas con la cifra en otra fila).
 */
export function guessTotalCents(lines: string[]): number | undefined {
  let best: number | undefined;
  lines.forEach((line, i) => {
    const esSubtotal = /sub\s*-?\s*total/i.test(line) && !/total\s+(presupuesto|general|con\s+iva|iva\s+incl)/i.test(line);
    if (!/total/i.test(line) || esSubtotal) return;
    let found = amountsIn(line);
    if (found.length === 0 && i + 1 < lines.length) found = amountsIn(lines[i + 1]);
    for (const c of found) if (best === undefined || c > best) best = c;
  });
  return best;
}

/** Texto del PDF agrupado en líneas (por la altura en la página), con pdf.js. */
export async function pdfLines(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const doc = await task.promise;
    const lines: string[] = [];
    // El total suele estar al final: basta con las últimas páginas.
    for (let n = Math.max(1, doc.numPages - 3); n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      const rows: { y: number; parts: { x: number; s: string }[] }[] = [];
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue;
        const [x, y] = [it.transform[4], it.transform[5]];
        let row = rows.find((r) => Math.abs(r.y - y) < 3);
        if (!row) rows.push((row = { y, parts: [] }));
        row.parts.push({ x, s: it.str });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) lines.push(r.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(' '));
    }
    return lines;
  } finally {
    void task.destroy();
  }
}

/** Total sugerido del PDF, o undefined si no se encuentra (o el PDF no tiene texto, p. ej. escaneado). */
export async function suggestPdfTotal(bytes: Uint8Array): Promise<number | undefined> {
  try {
    return guessTotalCents(await pdfLines(bytes));
  } catch {
    return undefined;
  }
}
