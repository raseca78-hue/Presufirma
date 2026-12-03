/**
 * Huellas SHA-256 para demostrar qué se firmó.
 * - textHash: lo que ve el cliente (presupuesto congelado + quién firma). Viaja en el enlace de vuelta.
 * - firmaHash: todo el registro de firma. Si algo cambia después, deja de coincidir.
 */
import type { Firma, Firmante, Snapshot } from './types';

export async function sha256Bytes(bytes: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function sha256(text: string): Promise<string> {
  return sha256Bytes(new TextEncoder().encode(text));
}

/** Serialización con orden de campos fijo (no depende de cómo se guardó el objeto). */
export function canonicalSnapshot(s: Snapshot): unknown[] {
  const e = s.empresa;
  const c = s.cliente;
  const base: unknown[] = [
    s.numero, s.fecha, s.validezDias,
    [e.nombreComercial, e.titular, e.nif, e.direccion, e.localidad, e.telefono, e.email],
    [c.nombre, c.nif, c.telefono, c.email, c.direccion],
    [s.obra.titulo, s.obra.direccion],
    s.partidas.map((p) => [p.concepto, p.cantidadMilli, p.unidad, p.precioCents]),
    s.ivaPct, s.condiciones,
  ];
  // Solo si hay PDF adjunto, para que las huellas de presupuestos con partidas no cambien.
  if (s.pdf) base.push(['pdf', s.pdf.sha256, s.pdf.nombre, s.pdf.paginas, s.pdf.totalCents]);
  return base;
}

export function textHash(s: Snapshot, f: Firmante): Promise<string> {
  return sha256(JSON.stringify([canonicalSnapshot(s), f.nombre, f.dni]));
}

export type FirmaHashInput = Omit<Firma, 'huella'>;

export function firmaHash(f: FirmaHashInput): Promise<string> {
  return sha256(JSON.stringify([
    canonicalSnapshot(f.snapshot), f.firmante.nombre, f.firmante.dni, f.signedAt, f.firmaPng, f.firmaEmpresaPng ?? null,
    f.remota, f.dispositivo, f.envioId ?? null, f.enviadoAt ?? null, f.enviadoA ?? null,
  ]));
}

export async function verifyFirma(f: Firma): Promise<boolean> {
  const { huella, ...rest } = f;
  return (await firmaHash(rest)) === huella;
}

/** Huella en grupos de 4 para compararla a simple vista. */
export function formatHash(h: string): string {
  return h.match(/.{1,4}/g)?.join(' ') ?? h;
}
