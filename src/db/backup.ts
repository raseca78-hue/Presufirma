import type { PresuDB } from './db';
import { SCHEMA_VERSION } from './db';
import type { Archivo, Presupuesto, Settings } from '../lib/types';

export interface BackupFile {
  app: 'presufirma';
  schema: number;
  exportedAt: string;
  settings: Settings | null;
  presupuestos: Presupuesto[];
  /** PDF adjuntos (desde el esquema 2). */
  archivos?: (Omit<Archivo, 'blob'> & { dataUrl: string })[];
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type || 'application/pdf'};base64,${btoa(bin)}`;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!m) throw new BackupError('Un PDF de la copia está dañado.');
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}

export class BackupError extends Error {}

export async function exportAll(db: PresuDB): Promise<BackupFile> {
  const [settings, presupuestos, archivos] = await Promise.all([db.settings.get('empresa'), db.presupuestos.toArray(), db.archivos.toArray()]);
  const used = new Set(presupuestos.map((p) => p.pdf?.fileId));
  return {
    app: 'presufirma', schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), settings: settings ?? null, presupuestos,
    archivos: await Promise.all(archivos.filter((a) => used.has(a.id)).map(async ({ blob, ...rest }) => ({ ...rest, dataUrl: await blobToDataUrl(blob) }))),
  };
}

export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('El archivo no es una copia de seguridad válida.');
  }
  const d = data as Partial<BackupFile>;
  if (!d || d.app !== 'presufirma') throw new BackupError('Este archivo no es una copia de PresuFirma.');
  if (typeof d.schema !== 'number' || d.schema > SCHEMA_VERSION)
    throw new BackupError('La copia es de una versión más nueva de la app. Actualiza la app antes de importarla.');
  if (!Array.isArray(d.presupuestos) || !d.presupuestos.every((p) => p && typeof p.id === 'string' && typeof p.numero === 'string' && Array.isArray(p.partidas)))
    throw new BackupError('La copia está incompleta o dañada.');
  if (d.settings !== null && (typeof d.settings !== 'object' || d.settings?.id !== 'empresa'))
    throw new BackupError('La copia está incompleta o dañada.');
  if (d.archivos !== undefined && (!Array.isArray(d.archivos) || !d.archivos.every((a) => a && typeof a.id === 'string' && typeof a.dataUrl === 'string')))
    throw new BackupError('La copia está incompleta o dañada.');
  return d as BackupFile;
}

/** Sustituye todos los datos por los de la copia, en una sola transacción. */
export async function importAll(db: PresuDB, backup: BackupFile): Promise<void> {
  const archivos: Archivo[] = (backup.archivos ?? []).map(({ dataUrl, ...rest }) => ({ ...rest, blob: dataUrlToBlob(dataUrl) }));
  await db.transaction('rw', db.settings, db.presupuestos, db.archivos, async () => {
    await Promise.all([db.settings.clear(), db.presupuestos.clear(), db.archivos.clear()]);
    if (backup.settings) await db.settings.put(backup.settings);
    await db.presupuestos.bulkPut(backup.presupuestos);
    await db.archivos.bulkPut(archivos);
  });
}
