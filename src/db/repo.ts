import type { PresuDB } from './db';
import { firmaHash, textHash, type FirmaHashInput } from '../lib/hash';
import { todayMadrid } from '../lib/dates';
import {
  buildSnapshot, checkFirmanteDni, cleanFirmante, DEFAULT_CONDICIONES, EMPTY_CLIENTE, empresaFrom, empresaReady,
  nextNumeroFrom, validatePresupuesto, type PresupuestoInput,
} from '../lib/presupuesto';
import type { ReturnLinkData } from '../lib/remote';
import type { Envio, Firma, Firmante, Partida, Presupuesto, Settings } from '../lib/types';

export const EMPTY_SETTINGS: Settings = {
  id: 'empresa', nombreComercial: '', titular: '', nif: '', direccion: '', localidad: '', telefono: '', email: '',
  ivaPct: 21, validezDias: 30, condiciones: DEFAULT_CONDICIONES,
};

export class RepoError extends Error {}

const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

export async function getSettings(db: PresuDB): Promise<Settings> {
  return (await db.settings.get('empresa')) ?? EMPTY_SETTINGS;
}

export async function saveSettings(db: PresuDB, s: Omit<Settings, 'id'>): Promise<void> {
  await db.settings.put({ ...s, id: 'empresa' });
}

export async function nextNumero(db: PresuDB, year = Number(todayMadrid().slice(0, 4))): Promise<string> {
  const numeros = (await db.presupuestos.toArray()).map((p) => p.numero);
  return nextNumeroFrom(numeros, year);
}

export function newPartida(): Partida {
  return { id: uuid(), concepto: '', cantidadMilli: 1000, unidad: 'ud', precioCents: 0 };
}

/** Datos iniciales de un presupuesto nuevo. */
export async function newDraft(db: PresuDB): Promise<PresupuestoInput> {
  const s = await getSettings(db);
  return {
    numero: await nextNumero(db), fecha: todayMadrid(), validezDias: s.validezDias, cliente: { ...EMPTY_CLIENTE },
    obra: { titulo: '', direccion: '' }, partidas: [newPartida()], ivaPct: s.ivaPct, condiciones: s.condiciones,
  };
}

async function otherNumeros(db: PresuDB, id?: string): Promise<string[]> {
  return (await db.presupuestos.toArray()).filter((p) => p.id !== id).map((p) => p.numero);
}

/**
 * Guarda un presupuesto nuevo o cambia uno existente.
 * Cambiar uno enviado anula el enlace (vuelve a borrador); uno rechazado también vuelve a borrador.
 * Los firmados no se pueden cambiar.
 */
export async function savePresupuesto(db: PresuDB, input: PresupuestoInput, id?: string): Promise<string> {
  return db.transaction('rw', db.presupuestos, async () => {
    const errs = validatePresupuesto(input, await otherNumeros(db, id));
    if (Object.keys(errs).length > 0) throw new RepoError(Object.values(errs)[0]);
    const t = now();
    const data = { ...input, numero: input.numero.trim() };
    if (id) {
      const existing = await db.presupuestos.get(id);
      if (!existing) throw new RepoError('El presupuesto ya no existe.');
      if (existing.estado === 'firmado') throw new RepoError('Un presupuesto firmado no se puede cambiar. Duplícalo para hacer otro.');
      const { envio: _e, rechazo: _r, ...rest } = existing;
      await db.presupuestos.put({ ...rest, ...data, estado: 'borrador', updatedAt: t });
      return id;
    }
    const newId = uuid();
    await db.presupuestos.add({ ...data, id: newId, estado: 'borrador', notaPrivada: '', createdAt: t, updatedAt: t });
    return newId;
  });
}

export async function getPresupuesto(db: PresuDB, id: string): Promise<Presupuesto | undefined> {
  return db.presupuestos.get(id);
}

/** Prepara el envío a distancia (o devuelve el que ya existe, para reenviar el mismo enlace). */
export async function createEnvio(db: PresuDB, id: string, telefono: string): Promise<Envio> {
  const settings = await getSettings(db);
  if (!empresaReady(settings)) throw new RepoError('Antes de enviar, rellena en Ajustes el nombre y el teléfono de tu empresa (al teléfono te llegará la firma).');
  return db.transaction('rw', db.presupuestos, async () => {
    const p = await db.presupuestos.get(id);
    if (!p) throw new RepoError('El presupuesto ya no existe.');
    if (p.estado === 'firmado') throw new RepoError('Este presupuesto ya está firmado.');
    if (p.estado === 'enviado' && p.envio) {
      if (telefono.trim() !== p.envio.telefono) {
        const envio = { ...p.envio, telefono: telefono.trim() };
        await db.presupuestos.update(id, { envio });
        return envio;
      }
      return p.envio;
    }
    const errs = validatePresupuesto(p);
    if (Object.keys(errs).length > 0) throw new RepoError(Object.values(errs)[0]);
    const envio: Envio = { id: uuid(), at: now(), telefono: telefono.trim(), snapshot: buildSnapshot(p, empresaFrom(settings)) };
    const { rechazo: _r, ...rest } = p;
    await db.presupuestos.put({ ...rest, estado: 'enviado', envio, updatedAt: now() });
    return envio;
  });
}

/** Anula el enlace enviado: si el cliente firma después, la firma no se acepta. */
export async function cancelEnvio(db: PresuDB, id: string): Promise<void> {
  await db.transaction('rw', db.presupuestos, async () => {
    const p = await db.presupuestos.get(id);
    if (!p || p.estado !== 'enviado') return;
    const { envio: _e, ...rest } = p;
    await db.presupuestos.put({ ...rest, estado: 'borrador', updatedAt: now() });
  });
}

function checkFirmante(f: Firmante) {
  if (!f.nombre) throw new RepoError('Falta el nombre de quien firma.');
  if (f.nombre.length > 120) throw new RepoError('Nombre demasiado largo.');
  const e = checkFirmanteDni(f.dni);
  if (e) throw new RepoError(e);
}

async function sealFirma(f: FirmaHashInput): Promise<Firma> {
  return { ...f, huella: await firmaHash(f) };
}

/**
 * Guarda el cambio solo si el presupuesto no ha cambiado mientras se calculaba la huella
 * (crypto.subtle no puede ir dentro de una transacción de IndexedDB).
 */
async function putIfUnchanged(db: PresuDB, before: Presupuesto, after: Presupuesto): Promise<void> {
  await db.transaction('rw', db.presupuestos, async () => {
    const cur = await db.presupuestos.get(before.id);
    if (!cur || cur.updatedAt !== before.updatedAt || cur.estado !== before.estado)
      throw new RepoError('El presupuesto ha cambiado mientras se guardaba. Vuelve a intentarlo.');
    await db.presupuestos.put(after);
  });
}

/** Firma en persona, en el móvil de la empresa. */
export async function signInPerson(
  db: PresuDB, id: string, data: { firmante: Firmante; firmaPng: string; dispositivo: string; consentimiento: boolean },
): Promise<void> {
  if (!data.consentimiento) throw new RepoError('El cliente debe aceptar el presupuesto y el tratamiento de sus datos.');
  if (!data.firmaPng.startsWith('data:image/png;base64,')) throw new RepoError('Falta la firma.');
  const firmante = cleanFirmante(data.firmante);
  checkFirmante(firmante);
  const settings = await getSettings(db);
  const p = await db.presupuestos.get(id);
  if (!p) throw new RepoError('El presupuesto ya no existe.');
  if (p.estado === 'firmado') throw new RepoError('Este presupuesto ya está firmado.');
  const errs = validatePresupuesto(p);
  if (Object.keys(errs).length > 0) throw new RepoError(Object.values(errs)[0]);
  const firma = await sealFirma({
    signedAt: now(), firmante, firmaPng: data.firmaPng, remota: false, dispositivo: data.dispositivo.slice(0, 200),
    snapshot: buildSnapshot(p, empresaFrom(settings)), consentimiento: true,
    ...(settings.firmaEmpresaPng ? { firmaEmpresaPng: settings.firmaEmpresaPng } : {}),
  });
  const { envio: _e, rechazo: _r, ...rest } = p;
  await putIfUnchanged(db, p, { ...rest, estado: 'firmado', firma, updatedAt: now() });
}

export type ImportResult = { id: string; tipo: 'firma' | 'rechazo'; repetido: boolean };

/**
 * Guarda la respuesta del cliente (firma o rechazo). Comprueba que lo que vio el cliente es exactamente lo enviado.
 * `firmaPng`: la firma dibujada a partir de los trazos del enlace (solo para firmas).
 * Abrir el mismo enlace dos veces no duplica nada.
 */
export async function importReturn(db: PresuDB, ret: ReturnLinkData, firmaPng: string | null): Promise<ImportResult> {
  const done = (await db.presupuestos.where('firma.envioId').equals(ret.envioId).first())
    ?? (await db.presupuestos.where('rechazo.envioId').equals(ret.envioId).first());
  if (done) return { id: done.id, tipo: done.estado === 'firmado' ? 'firma' : 'rechazo', repetido: true };
  const p = await db.presupuestos.where('envio.id').equals(ret.envioId).first();
  if (!p || !p.envio) throw new RepoError('NO_ENVIO');
  const envio = p.envio;
  const firmante = cleanFirmante(ret.firmante);
  if ((await textHash(envio.snapshot, firmante)) !== ret.hash)
    throw new RepoError('Lo que ha respondido el cliente no coincide con el presupuesto que le enviaste. No se ha guardado. Envíale un enlace nuevo.');
  if (Date.parse(ret.at) < Date.parse(envio.at) - 5 * 60_000)
    throw new RepoError('La fecha de la respuesta es anterior al envío. No se ha guardado.');
  const { envio: _e, rechazo: _r, ...rest } = p;
  if (ret.tipo === 'rechazo') {
    await putIfUnchanged(db, p, { ...rest, estado: 'rechazado', rechazo: { at: ret.at, motivo: ret.motivo.trim(), remota: true, envioId: envio.id }, updatedAt: now() });
    return { id: p.id, tipo: 'rechazo', repetido: false };
  }
  if (!firmaPng?.startsWith('data:image/png;base64,')) throw new RepoError('La firma recibida está vacía.');
  checkFirmante(firmante);
  const settings = await getSettings(db);
  const firma = await sealFirma({
    signedAt: ret.at, firmante, firmaPng, remota: true, dispositivo: ret.dispositivo.slice(0, 200), envioId: envio.id,
    enviadoAt: envio.at, snapshot: envio.snapshot, consentimiento: true,
    ...(envio.telefono ? { enviadoA: envio.telefono } : {}),
    ...(settings.firmaEmpresaPng ? { firmaEmpresaPng: settings.firmaEmpresaPng } : {}),
  });
  await putIfUnchanged(db, p, { ...rest, estado: 'firmado', firma, updatedAt: now() });
  return { id: p.id, tipo: 'firma', repetido: false };
}

/** Copia como borrador nuevo, con número y fecha nuevos. */
export async function duplicatePresupuesto(db: PresuDB, id: string): Promise<string> {
  const p = await db.presupuestos.get(id);
  if (!p) throw new RepoError('El presupuesto ya no existe.');
  // Un firmado se duplica con los datos que se firmaron.
  const src: PresupuestoInput = p.firma
    ? { ...p.firma.snapshot, partidas: p.firma.snapshot.partidas.map((x) => ({ ...x, id: uuid() })) }
    : { ...p, partidas: p.partidas.map((x) => ({ ...x, id: uuid() })) };
  return savePresupuesto(db, {
    numero: await nextNumero(db), fecha: todayMadrid(), validezDias: src.validezDias, cliente: { ...src.cliente },
    obra: { ...src.obra }, partidas: src.partidas, ivaPct: src.ivaPct, condiciones: src.condiciones,
  });
}

export async function deletePresupuesto(db: PresuDB, id: string): Promise<void> {
  await db.transaction('rw', db.presupuestos, async () => {
    const p = await db.presupuestos.get(id);
    if (!p) return;
    if (p.estado === 'firmado') throw new RepoError('Un presupuesto firmado no se puede borrar: hay que conservarlo como prueba.');
    await db.presupuestos.delete(id);
  });
}

export async function updateNotaPrivada(db: PresuDB, id: string, nota: string): Promise<void> {
  const n = await db.presupuestos.update(id, { notaPrivada: nota.slice(0, 5000) });
  if (n === 0) throw new RepoError('El presupuesto ya no existe.');
}

export async function eraseAll(db: PresuDB): Promise<void> {
  await db.transaction('rw', db.settings, db.presupuestos, async () => {
    await Promise.all([db.settings.clear(), db.presupuestos.clear()]);
  });
}
