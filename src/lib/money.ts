/**
 * Dinero en céntimos enteros y cantidades en milésimas enteras.
 * Acepta formato español ("1.250,50", "250.000") y también punto decimal ("1250.50").
 */
export type Parsed = { ok: true; value: number } | { ok: false; error: string };

const MAX_PRICE_CENTS = 10_000_000_00; // 10 millones de euros por unidad
const MAX_QTY_MILLI = 999_999_999; // 999.999,999

/** Normaliza un número escrito a la española o con punto decimal. Devuelve [entero, decimales] o null. */
function normalize(raw: string): [string, string] | null {
  let s = raw;
  if (s.includes(',')) {
    if ((s.match(/,/g) ?? []).length > 1) return null;
    if (!/^\d{1,3}(\.\d{3})*,\d*$|^\d+,\d*$/.test(s)) return null;
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const m = /^(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) return null;
  return [m[1], m[2] ?? ''];
}

export function parseEurosToCents(input: string, opts: { allowNegative?: boolean } = {}): Parsed {
  let raw = input.trim().replace(/[\s€]/g, '');
  if (raw === '') return { ok: false, error: 'Indica el precio.' };
  let sign = 1;
  if (raw.startsWith('-')) {
    if (!opts.allowNegative) return { ok: false, error: 'No puede ser negativo.' };
    sign = -1;
    raw = raw.slice(1);
  }
  const n = normalize(raw);
  if (!n || n[1].length > 2) return { ok: false, error: 'Precio no válido (máximo 2 decimales).' };
  const cents = Number(n[0]) * 100 + Number((n[1] + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents > MAX_PRICE_CENTS) return { ok: false, error: 'Precio demasiado grande.' };
  return { ok: true, value: sign * cents || 0 };
}

export function parseQuantityToMilli(input: string): Parsed {
  const raw = input.trim().replace(/\s/g, '');
  if (raw === '') return { ok: false, error: 'Indica la cantidad.' };
  if (raw.startsWith('-')) return { ok: false, error: 'La cantidad no puede ser negativa.' };
  const n = normalize(raw);
  if (!n || n[1].length > 3) return { ok: false, error: 'Cantidad no válida (máximo 3 decimales).' };
  const milli = Number(n[0]) * 1000 + Number((n[1] + '000').slice(0, 3));
  if (milli === 0) return { ok: false, error: 'La cantidad debe ser mayor que cero.' };
  if (!Number.isSafeInteger(milli) || milli > MAX_QTY_MILLI) return { ok: false, error: 'Cantidad demasiado grande.' };
  return { ok: true, value: milli };
}

const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
const qty = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3, useGrouping: 'always' } as Intl.NumberFormatOptions);

/** "1.250,50 €" (siempre con dos decimales). Espacios normales para que el PDF los muestre bien. */
export function formatCents(cents: number): string {
  return eur.format(cents / 100).replace(/[  ]/g, ' ');
}

export function formatQty(milli: number): string {
  return qty.format(milli / 1000).replace(/[  ]/g, ' ');
}

/** Para rellenar campos: 125050 → "1250,50"; -500 → "-5,00"; 100000 → "1000". */
export function centsToInput(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const a = Math.abs(cents);
  const rest = a % 100;
  return `${sign}${Math.floor(a / 100)}${rest === 0 ? '' : ',' + String(rest).padStart(2, '0')}`;
}

export function milliToInput(milli: number): string {
  const rest = milli % 1000;
  return `${Math.floor(milli / 1000)}${rest === 0 ? '' : ',' + String(rest).padStart(3, '0').replace(/0+$/, '')}`;
}

/** Redondeo de un cociente entero a la unidad, mitades lejos de cero (como se redondea en facturación). */
function divRound(num: bigint, den: bigint): bigint {
  const neg = num < 0n !== den < 0n;
  const a = num < 0n ? -num : num;
  const b = den < 0n ? -den : den;
  const q = (a * 2n + b) / (b * 2n);
  return neg ? -q : q;
}

/** Importe de una partida en céntimos: cantidad × precio, redondeado al céntimo. */
export function lineTotalCents(cantidadMilli: number, precioCents: number): number {
  return Number(divRound(BigInt(cantidadMilli) * BigInt(precioCents), 1000n));
}

export interface Totals {
  baseCents: number;
  ivaCents: number;
  totalCents: number;
}

export function computeTotals(partidas: { cantidadMilli: number; precioCents: number }[], ivaPct: number): Totals {
  const baseCents = partidas.reduce((s, p) => s + lineTotalCents(p.cantidadMilli, p.precioCents), 0);
  // IVA con hasta 2 decimales de porcentaje: se trabaja en centésimas de punto.
  const pctHundredths = Math.round(ivaPct * 100);
  const ivaCents = Number(divRound(BigInt(baseCents) * BigInt(pctHundredths), 10_000n));
  return { baseCents, ivaCents, totalCents: baseCents + ivaCents };
}

export function parseIvaPct(input: string): Parsed {
  const raw = input.replace('%', '').trim().replace(',', '.');
  if (raw === '') return { ok: false, error: 'Indica el IVA (0 si no lleva).' };
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(raw)) return { ok: false, error: 'IVA no válido.' };
  const v = Number(raw);
  if (v > 50) return { ok: false, error: 'IVA no válido.' };
  return { ok: true, value: v };
}

export function formatPct(v: number): string {
  return `${String(v).replace('.', ',')} %`;
}

/** Total con IVA de lo que ve el cliente (partidas o PDF adjunto). */
export function snapshotTotals(s: { partidas: { cantidadMilli: number; precioCents: number }[]; ivaPct: number; pdf?: { totalCents: number } }): Totals {
  if (s.pdf) return { baseCents: s.pdf.totalCents, ivaCents: 0, totalCents: s.pdf.totalCents };
  return computeTotals(s.partidas, s.ivaPct);
}
