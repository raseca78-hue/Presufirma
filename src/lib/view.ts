import { buildSnapshot, empresaFrom } from './presupuesto';
import { computeTotals, snapshotTotals } from './money';
import type { Presupuesto, Settings, Snapshot } from './types';

/** Lo que se muestra de un presupuesto: lo firmado, lo enviado o, si es borrador, los datos actuales. */
export function currentSnapshot(p: Presupuesto, settings: Settings): Snapshot {
  return p.firma?.snapshot ?? p.envio?.snapshot ?? buildSnapshot(p, empresaFrom(settings));
}

export function totalOf(p: Presupuesto): number {
  const s = p.firma?.snapshot ?? p.envio?.snapshot;
  if (s) return snapshotTotals(s).totalCents;
  return p.pdf ? (p.totalPdfCents ?? 0) : computeTotals(p.partidas, p.ivaPct).totalCents;
}
