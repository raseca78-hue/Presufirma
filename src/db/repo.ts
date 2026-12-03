import type { PresuDB } from './db';
import { firmaHash, sha256Bytes, textHash, type FirmaHashInput } from '../lib/hash';
import { todayMadrid } from '../lib/dates';
import {
  buildSnapshot, checkFirmanteDni, MAX_PDF_BYTES, cleanFirmante, DEFAULT_CONDICIONES, EMPTY_CLIENTE, empresaFrom, empresaReady,
  nextNumeroFrom, validatePresupuesto, type PresupuestoInput,
} from '../lib/presupuesto';
import type { ReturnLinkData } from '../lib/remote';
import { randomKey } from '../lib/cloud';


import type { Envio, Firma, Firmante, Partida, PdfAdjunto, Presupuesto, Remoto, Settings } from '../lib/types';

export const EMPTY_SETTINGS: Settings = {
  id: 'empresa', nombreComercial: '', titular: '', nif: '', direccion: '', localidad: '', telefono: '', email: '',
  ivaPct: 21, validezDias: 30, condiciones: DEFAULT_CONDICIONES,
};

export class RepoError extends Error {}

const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

/**
 * Qué hacer con un PDF subido al servidor cuando su enlace deja de valer (se cambia, se anula o se firma en persona).
 * La app lo borra del servidor; en los tests no se hace nada. Si falla, el PDF caduca solo.
 */
export const remoteHooks: { discard: (r: Remoto, clave: string) => void } = { discard: () => {} };

async function discardRemote(db: PresuDB, r: Remoto | undefined) {
  if (!r) return;
  const clave = (await getSettings(db)).claveServidor;
  if (clave) remoteHooks.discard(r, clave);
}

/** Clave de este móvil para el servidor de PDF; se crea y se guarda la primera vez. */
export async function ensureClave(db: PresuDB): Promise<string> {
  const s = await getSettings(db);
  if (s.claveServidor) return s.claveServidor;
  const clave = randomKey();
  await db.settings.put({ ...s, claveServidor: clave });
  return clave;
}

/**
 * Guarda un PDF adjunto en el móvil. `paginas` lo calcula quien llama (lib/pdfdoc.ts).
 * Devuelve sus datos para el presupuesto.
 */
export async function addArchivo(db: PresuDB, bytes: Uint8Array<ArrayBuffer>, nombre: string, paginas: number): Promise<PdfAdjunto> {
  if (bytes.length === 0) throw new RepoError('El PDF está vacío.');
  if (bytes.length > MAX_PDF_BYTES) throw new RepoError('El PDF pesa más de 15 MB.');
  const fileId = uuid();
  const sha256 = await sha256Bytes(bytes);
  await db.archivos.add({ id: fileId, blob: new Blob([bytes], { type: 'application/pdf' }), createdAt: now() });
  return { fileId, sha256, nombre: nombre.trim() || 'presupuesto.pdf', bytes: bytes.length, paginas };
}

/** Bytes del PDF adjunto, comprobando que no ha cambiado desde que se adjuntó. */
export async function readArchivo(db: PresuDB, pdf: PdfAdjunto): Promise<Uint8Array<ArrayBuffer>> {
  const a = await db.archivos.get(pdf.fileId);
  if (!a) throw new RepoError('No encuentro el PDF adjunto en este móvil. Vuelve a adjuntarlo.');
  const bytes = new Uint8Array(await a.blob.arrayBuffer());
  if ((await sha256Bytes(bytes)) !== pdf.sha256) throw new RepoError('El PDF guardado está dañado. Vuelve a adjuntarlo.');
  return bytes;
}

/** Borra los PDF que ya no usa ningún presupuesto (p. ej. adjuntados y descartados), con más de un día. */
export async function cleanOrphanArchivos(db: PresuDB, olderThanMs = 86_400_000): Promise<number> {
  const used = new Set((await db.presupuestos.toArray()).map((p) => p.pdf?.fileId).filter(Boolean));
  const limit = new Date(Date.now() - olderThanMs).toISOString();
  const old = (await db.archivos.where('createdAt').below(limit).primaryKeys()).filter((id) => !used.has(id));
  await db.archivos.bulkDelete(old);
  return old.length;
}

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
  let gone: { remoto?: Remoto; fileId?: string } = {};
  const newId = await db.transaction('rw', db.presupuestos, db.archivos, async () => {
    // Un presupuesto es de partidas o de PDF: nunca se guardan restos del otro tipo.
    const data: PresupuestoInput = input.pdf
      ? { ...input, numero: input.numero.trim(), partidas: [], ivaPct: 0 }
      : { ...input, numero: input.numero.trim(), pdf: undefined, totalPdfCents: undefined };
    const errs = validatePresupuesto(data, await otherNumeros(db, id));
    if (Object.keys(errs).length > 0) throw new RepoError(Object.values(errs)[0]);
    const t = now();
    if (data.pdf && !(await db.archivos.get(data.pdf.fileId))) throw new RepoError('No encuentro el PDF adjunto. Vuelve a adjuntarlo.');
    if (id) {
      const existing = await db.presupuestos.get(id);
      if (!existing) throw new RepoError('El presupuesto ya no existe.');
      if (existing.estado === 'firmado') throw new RepoError('Un presupuesto firmado no se puede cambiar. Duplícalo para hacer otro.');
      const { envio, rechazo: _r, pdf: _p, totalPdfCents: _t, ...rest } = existing;
      const changed: Presupuesto = { ...rest, ...data, estado: 'borrador', updatedAt: t };
      if (!changed.pdf) delete changed.pdf;
      if (changed.totalPdfCents === undefined) delete changed.totalPdfCents;
      await db.presupuestos.put(changed);
      gone = { remoto: envio?.remoto, fileId: existing.pdf && existing.pdf.fileId !== data.pdf?.fileId ? existing.pdf.fileId : undefined };
      if (gone.fileId) await db.archivos.delete(gone.fileId);
      return id;
    }
    const nid = uuid();
    const row: Presupuesto = { ...data, id: nid, estado: 'borrador', notaPrivada: '', createdAt: t, updatedAt: t };
    if (!row.pdf) delete row.pdf;
    if (row.totalPdfCents === undefined) delete row.totalPdfCents;
    await db.presupuestos.add(row);
    return nid;
  });
  await discardRemote(db, gone.remoto);
  return newId;
}

export async function getPresupuesto(db: PresuDB, id: string): Promise<Presupuesto | undefined> {
  return db.presupuestos.get(id);
}

/** Sube el PDF cifrado; se inyecta para poder probar sin red. */
export type Uploader = (bytes: Uint8Array<ArrayBuffer>, clave: string) => Promise<Remoto>;

/** Prepara el envío a distancia (o devuelve el que ya existe, para reenviar el mismo enlace). */
export async function createEnvio(db: PresuDB, id: string, telefono: string, upload?: Uploader): Promise<Envio> {
  const settings = await getSettings(db);
  if (!empresaReady(settings)) throw new RepoError('Antes de enviar, rellena en Ajustes el nombre y el teléfono de tu empresa (al teléfono te llegará la firma).');
  const p = await db.presupuestos.get(id);
  if (!p) throw new RepoError('El presupuesto ya no existe.');
  if (p.estado === 'firmado') throw new RepoError('Este presupuesto ya está firmado.');
  if (p.estado === 'enviado' && p.envio) {
    const envio = { ...p.envio, telefono: telefono.trim() };
    if (envio.telefono !== p.envio.telefono) await db.presupuestos.update(id, { envio });
    return envio;
  }
  const errs = validatePresupuesto(p);
  if (Object.keys(errs).length > 0) throw new RepoError(Object.values(errs)[0]);
  let remoto: Remoto | undefined;
  if (p.pdf) {
    if (!upload) throw new RepoError('El envío de PDF a distancia no está activado todavía. Puedes firmarlo en persona.');
    remoto = await upload(await readArchivo(db, p.pdf), await ensureClave(db));
  }
  const envio: Envio = { id: uuid(), at: now(), telefono: telefono.trim(), snapshot: buildSnapshot(p, empresaFrom(settings)), ...(remoto ? { remoto } : {}) };
  const { rechazo: _r, ...rest } = p;
  try {
    await putIfUnchanged(db, p, { ...rest, estado: 'enviado', envio, updatedAt: now() });
  } catch (e) {
    await discardRemote(db, remoto);
    throw e;
  }
  return envio;
}

/** Anula el enlace enviado: si el cliente firma después, la firma no se acepta. */
export async function cancelEnvio(db: PresuDB, id: string): Promise<void> {
  const remoto = await db.transaction('rw', db.presupuestos, async () => {
    const p = await db.presupuestos.get(id);
    if (!p || p.estado !== 'enviado') return undefined;
    const { envio, ...rest } = p;
    await db.presupuestos.put({ ...rest, estado: 'borrador', updatedAt: now() });
    return envio?.remoto;
  });
  await discardRemote(db, remoto);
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
  const { envio, rechazo: _r, ...rest } = p;
  await putIfUnchanged(db, p, { ...rest, estado: 'firmado', firma, updatedAt: now() });
  await discardRemote(db, envio?.remoto);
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
  const base = { numero: await nextNumero(db), fecha: todayMadrid() };
  if (p.pdf) {
    // El PDF se copia: cada presupuesto tiene el suyo y borrar uno no afecta al otro.
    const pdf = await addArchivo(db, await readArchivo(db, p.pdf), p.pdf.nombre, p.pdf.paginas);
    return savePresupuesto(db, {
      ...base, validezDias: p.validezDias, cliente: { ...p.cliente }, obra: { ...p.obra }, partidas: [], ivaPct: 0,
      condiciones: p.condiciones, pdf, totalPdfCents: p.totalPdfCents,
    });
  }
  // Un firmado se duplica con los datos que se firmaron.
  const src = p.firma ? p.firma.snapshot : p;
  return savePresupuesto(db, {
    ...base, validezDias: src.validezDias, cliente: { ...src.cliente }, obra: { ...src.obra },
    partidas: src.partidas.map((x) => ({ ...x, id: uuid() })), ivaPct: src.ivaPct, condiciones: src.condiciones,
  });
}

export async function deletePresupuesto(db: PresuDB, id: string): Promise<void> {
  const remoto = await db.transaction('rw', db.presupuestos, db.archivos, async () => {
    const p = await db.presupuestos.get(id);
    if (!p) return undefined;
    if (p.estado === 'firmado') throw new RepoError('Un presupuesto firmado no se puede borrar: hay que conservarlo como prueba.');
    await db.presupuestos.delete(id);
    if (p.pdf) await db.archivos.delete(p.pdf.fileId);
    return p.envio?.remoto;
  });
  await discardRemote(db, remoto);
}

export async function updateNotaPrivada(db: PresuDB, id: string, nota: string): Promise<void> {
  const n = await db.presupuestos.update(id, { notaPrivada: nota.slice(0, 5000) });
  if (n === 0) throw new RepoError('El presupuesto ya no existe.');
}

export async function eraseAll(db: PresuDB): Promise<void> {
  await db.transaction('rw', db.settings, db.presupuestos, db.archivos, async () => {
    await Promise.all([db.settings.clear(), db.presupuestos.clear(), db.archivos.clear()]);
  });
}
