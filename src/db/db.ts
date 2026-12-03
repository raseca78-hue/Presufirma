import Dexie, { type EntityTable } from 'dexie';
import type { Archivo, Presupuesto, Settings } from '../lib/types';

export class PresuDB extends Dexie {
  settings!: EntityTable<Settings, 'id'>;
  presupuestos!: EntityTable<Presupuesto, 'id'>;
  archivos!: EntityTable<Archivo, 'id'>;

  constructor(name = 'presufirma') {
    super(name);
    this.version(1).stores({
      settings: 'id',
      presupuestos: 'id, numero, estado, updatedAt, envio.id, firma.envioId, rechazo.envioId',
    });
    // v2: PDF adjuntos (presupuestos hechos en otro programa). No cambia los datos existentes.
    this.version(2).stores({ archivos: 'id, createdAt' });
  }
}

export const db = new PresuDB();

export const SCHEMA_VERSION = 2;
