import type { PresuDB } from './db';
import { SCHEMA_VERSION } from './db';
import type { Presupuesto, Settings } from '../lib/types';

export interface BackupFile {
  app: 'presufirma';
  schema: number;
  exportedAt: string;
  settings: Settings | null;
  presupuestos: Presupuesto[];
}

export class BackupError extends Error {}

export async function exportAll(db: PresuDB): Promise<BackupFile> {
  const [settings, presupuestos] = await Promise.all([db.settings.get('empresa'), db.presupuestos.toArray()]);
  return { app: 'presufirma', schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), settings: settings ?? null, presupuestos };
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
  return d as BackupFile;
}

/** Sustituye todos los datos por los de la copia, en una sola transacción. */
export async function importAll(db: PresuDB, backup: BackupFile): Promise<void> {
  await db.transaction('rw', db.settings, db.presupuestos, async () => {
    await Promise.all([db.settings.clear(), db.presupuestos.clear()]);
    if (backup.settings) await db.settings.put(backup.settings);
    await db.presupuestos.bulkPut(backup.presupuestos);
  });
}
