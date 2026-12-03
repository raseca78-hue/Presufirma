import Dexie, { type EntityTable } from 'dexie';
import type { Presupuesto, Settings } from '../lib/types';

export class PresuDB extends Dexie {
  settings!: EntityTable<Settings, 'id'>;
  presupuestos!: EntityTable<Presupuesto, 'id'>;

  constructor(name = 'presufirma') {
    super(name);
    this.version(1).stores({
      settings: 'id',
      presupuestos: 'id, numero, estado, updatedAt, envio.id, firma.envioId, rechazo.envioId',
    });
  }
}

export const db = new PresuDB();

export const SCHEMA_VERSION = 1;
