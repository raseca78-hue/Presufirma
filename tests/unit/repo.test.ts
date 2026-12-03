import { beforeEach, describe, expect, it } from 'vitest';
import { PresuDB } from '../../src/db/db';
import {
  cancelEnvio, createEnvio, deletePresupuesto, duplicatePresupuesto, EMPTY_SETTINGS, importReturn, newDraft, RepoError,
  savePresupuesto, saveSettings, signInPerson,
} from '../../src/db/repo';
import { exportAll, importAll, parseBackup } from '../../src/db/backup';
import { verifyFirma, textHash } from '../../src/lib/hash';
import {
  decodeStrokes, encodeStrokes, extractLinkData, makeReturnLink, makeSignLink, readReturnLink, readSignLink, RemoteError, waPhone, waUrl,
} from '../../src/lib/remote';
import { empresa, input } from './fixtures';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const BASE = 'https://raseca78-hue.github.io/presufirma/';
const firmante = { nombre: 'Ana Pérez', dni: '12345678Z' };
const strokes = [[{ x: 10, y: 10 }, { x: 60, y: 40 }, { x: 120, y: 20 }]];

let db: PresuDB;
beforeEach(async () => {
  db = new PresuDB(`test-${crypto.randomUUID()}`);
  await db.open();
  await saveSettings(db, { ...EMPTY_SETTINGS, ...empresa, firmaEmpresaPng: PNG });
});

/** Simula lo que hace el móvil del cliente: abre el enlace, firma y genera el enlace de vuelta. */
async function clientResponds(link: string, tipo: 'firma' | 'rechazo' = 'firma', who = firmante) {
  const d = extractLinkData(link)!;
  const data = await readSignLink(d.d);
  const hash = await textHash(data.snapshot, who);
  const ret = tipo === 'firma'
    ? await makeReturnLink({ tipo, envioId: data.envioId, at: new Date().toISOString(), hash, firmante: who, strokes, dispositivo: 'iPhone' }, BASE)
    : await makeReturnLink({ tipo, envioId: data.envioId, at: new Date().toISOString(), hash, firmante: who, motivo: 'Muy caro', dispositivo: 'iPhone' }, BASE);
  return readReturnLink(extractLinkData(ret)!.d);
}

describe('guardar presupuestos', () => {
  it('borrador nuevo con numeración y valores por defecto', async () => {
    const d = await newDraft(db);
    expect(d.numero).toMatch(/^\d{4}-001$/);
    expect(d.ivaPct).toBe(21);
    expect(d.partidas).toHaveLength(1);
    const id = await savePresupuesto(db, { ...input(), numero: d.numero });
    expect((await newDraft(db)).numero).toMatch(/-002$/);
    expect((await db.presupuestos.get(id))!.estado).toBe('borrador');
  });
  it('no deja números repetidos ni datos inválidos', async () => {
    await savePresupuesto(db, input());
    await expect(savePresupuesto(db, input())).rejects.toThrow(/otro presupuesto/);
    await expect(savePresupuesto(db, { ...input(), numero: 'X', partidas: [] })).rejects.toBeInstanceOf(RepoError);
  });
});

describe('firma en persona', () => {
  it('congela los datos, guarda la firma de la empresa y la huella es verificable', async () => {
    const id = await savePresupuesto(db, input());
    await signInPerson(db, id, { firmante, firmaPng: PNG, dispositivo: 'test', consentimiento: true });
    const p = (await db.presupuestos.get(id))!;
    expect(p.estado).toBe('firmado');
    expect(p.firma!.remota).toBe(false);
    expect(p.firma!.firmaEmpresaPng).toBe(PNG);
    expect(p.firma!.snapshot.empresa.nombreComercial).toBe('Construcciones Ejemplo');
    expect(await verifyFirma(p.firma!)).toBe(true);
    expect(await verifyFirma({ ...p.firma!, firmante: { ...firmante, nombre: 'Otra' } })).toBe(false);
    // Firmado: ni se cambia ni se borra.
    await expect(savePresupuesto(db, input(), id)).rejects.toThrow(/firmado/);
    await expect(deletePresupuesto(db, id)).rejects.toThrow(/conservarlo/);
    await expect(signInPerson(db, id, { firmante, firmaPng: PNG, dispositivo: 'test', consentimiento: true })).rejects.toThrow(/ya está firmado/);
  });
  it('exige aceptación, firma y nombre', async () => {
    const id = await savePresupuesto(db, input());
    await expect(signInPerson(db, id, { firmante, firmaPng: PNG, dispositivo: '', consentimiento: false })).rejects.toThrow(/aceptar/);
    await expect(signInPerson(db, id, { firmante, firmaPng: '', dispositivo: '', consentimiento: true })).rejects.toThrow(/firma/);
    await expect(signInPerson(db, id, { firmante: { nombre: ' ', dni: '' }, firmaPng: PNG, dispositivo: '', consentimiento: true })).rejects.toThrow(/nombre/);
    await expect(signInPerson(db, id, { firmante: { nombre: 'Ana', dni: '12345678A' }, firmaPng: PNG, dispositivo: '', consentimiento: true })).rejects.toThrow(/DNI/);
  });
});

describe('firma a distancia', () => {
  it('ida y vuelta completa', async () => {
    const id = await savePresupuesto(db, input());
    const envio = await createEnvio(db, id, '611 222 333');
    expect((await db.presupuestos.get(id))!.estado).toBe('enviado');
    // Reenviar devuelve el mismo enlace.
    expect((await createEnvio(db, id, '611 222 333')).id).toBe(envio.id);
    const link = await makeSignLink(envio.id, envio.snapshot, BASE);
    expect(link.startsWith(`${BASE}#/firmar?d=`)).toBe(true);
    const ret = await clientResponds(link);
    const r = await importReturn(db, ret, PNG);
    expect(r).toEqual({ id, tipo: 'firma', repetido: false });
    const p = (await db.presupuestos.get(id))!;
    expect(p.estado).toBe('firmado');
    expect(p.envio).toBeUndefined();
    expect(p.firma!.remota).toBe(true);
    expect(p.firma!.enviadoA).toBe('611 222 333');
    expect(await verifyFirma(p.firma!)).toBe(true);
    // Abrir el enlace otra vez no duplica nada.
    expect(await importReturn(db, ret, PNG)).toEqual({ id, tipo: 'firma', repetido: true });
  });
  it('el cliente puede rechazarlo', async () => {
    const id = await savePresupuesto(db, input());
    const envio = await createEnvio(db, id, '');
    const ret = await clientResponds(await makeSignLink(envio.id, envio.snapshot, BASE), 'rechazo');
    expect((await importReturn(db, ret, null)).tipo).toBe('rechazo');
    const p = (await db.presupuestos.get(id))!;
    expect(p.estado).toBe('rechazado');
    expect(p.rechazo!.motivo).toBe('Muy caro');
    // Se puede corregir y volver a enviar.
    await savePresupuesto(db, { ...input(), ivaPct: 21 }, id);
    expect((await db.presupuestos.get(id))!.estado).toBe('borrador');
  });
  it('si se cambia el presupuesto después de enviarlo, la firma antigua no vale', async () => {
    const id = await savePresupuesto(db, input());
    const envio = await createEnvio(db, id, '');
    const ret = await clientResponds(await makeSignLink(envio.id, envio.snapshot, BASE));
    await savePresupuesto(db, { ...input(), ivaPct: 21 }, id);
    await expect(importReturn(db, ret, PNG)).rejects.toThrow('NO_ENVIO');
    expect((await db.presupuestos.get(id))!.estado).toBe('borrador');
  });
  it('envío anulado: la firma no se guarda', async () => {
    const id = await savePresupuesto(db, input());
    const envio = await createEnvio(db, id, '');
    const ret = await clientResponds(await makeSignLink(envio.id, envio.snapshot, BASE));
    await cancelEnvio(db, id);
    await expect(importReturn(db, ret, PNG)).rejects.toThrow('NO_ENVIO');
  });
  it('rechaza una respuesta manipulada', async () => {
    const id = await savePresupuesto(db, input());
    const envio = await createEnvio(db, id, '');
    const ret = await clientResponds(await makeSignLink(envio.id, { ...envio.snapshot, ivaPct: 0 }, BASE));
    await expect(importReturn(db, ret, PNG)).rejects.toThrow(/no coincide/);
    expect((await db.presupuestos.get(id))!.estado).toBe('enviado');
  });
  it('quien firma puede poner su DNI si el presupuesto no lo tenía', async () => {
    const id = await savePresupuesto(db, { ...input(), cliente: { ...input().cliente, nif: '' } });
    const envio = await createEnvio(db, id, '');
    const ret = await clientResponds(await makeSignLink(envio.id, envio.snapshot, BASE), 'firma', { nombre: 'Ana Pérez', dni: 'X1234567L' });
    await importReturn(db, ret, PNG);
    expect((await db.presupuestos.get(id))!.firma!.firmante.dni).toBe('X1234567L');
  });
  it('sin datos de empresa no se puede enviar', async () => {
    await saveSettings(db, { ...EMPTY_SETTINGS });
    const id = await savePresupuesto(db, input());
    await expect(createEnvio(db, id, '')).rejects.toThrow(/Ajustes/);
  });
});

describe('enlaces', () => {
  it('enlaces dañados dan un error comprensible', async () => {
    await expect(readSignLink('abc')).rejects.toBeInstanceOf(RemoteError);
    await expect(readReturnLink('abc')).rejects.toBeInstanceOf(RemoteError);
    await expect(readSignLink('')).rejects.toBeInstanceOf(RemoteError);
  });
  it('extrae el enlace de un mensaje de WhatsApp', () => {
    expect(extractLinkData(`He firmado.\n\n${BASE}#/recibir?d=abc_DEF-123\n`)).toEqual({ route: 'recibir', d: 'abc_DEF-123' });
    expect(extractLinkData('hola')).toBeNull();
  });
  it('los trazos sobreviven al viaje', () => {
    const back = decodeStrokes(encodeStrokes(strokes));
    expect(back[0][0]).toEqual({ x: 10, y: 10 });
    expect(back[0][2]).toEqual({ x: 120, y: 20 });
    expect(() => decodeStrokes([[1, 2, 3]])).toThrow(RemoteError);
  });
  it('un presupuesto de 60 partidas cabe en un enlace razonable', async () => {
    const p = input();
    const partidas = Array.from({ length: 60 }, (_, i) => ({ concepto: `Partida número ${i + 1}: suministro y colocación de material con mano de obra incluida`, cantidadMilli: 1000 * (i + 1), unidad: 'm²', precioCents: 1000 + i }));
    const link = await makeSignLink('x', { ...p, empresa, partidas }, BASE);
    expect(link.length).toBeLessThan(8000);
  });
  it('WhatsApp', () => {
    expect(waPhone('611 22 23 33')).toBe('34611222333');
    expect(waPhone('+44 7700 900123')).toBe('447700900123');
    expect(waUrl('', 'hola y adiós')).toBe('https://wa.me/?text=hola%20y%20adi%C3%B3s');
  });
});

describe('otros', () => {
  it('duplicar un firmado crea un borrador con lo que se firmó', async () => {
    const id = await savePresupuesto(db, input());
    await signInPerson(db, id, { firmante, firmaPng: PNG, dispositivo: '', consentimiento: true });
    const copy = (await db.presupuestos.get(await duplicatePresupuesto(db, id)))!;
    expect(copy.estado).toBe('borrador');
    expect(copy.numero).not.toBe('2026-001');
    expect(copy.partidas).toHaveLength(2);
    expect(copy.partidas[0].id).not.toBe('a');
    expect(copy.firma).toBeUndefined();
  });
  it('borrar un borrador', async () => {
    const id = await savePresupuesto(db, input());
    await deletePresupuesto(db, id);
    expect(await db.presupuestos.count()).toBe(0);
  });
  it('copia de seguridad: exportar, comprobar e importar', async () => {
    const id = await savePresupuesto(db, input());
    await signInPerson(db, id, { firmante, firmaPng: PNG, dispositivo: '', consentimiento: true });
    const text = JSON.stringify(await exportAll(db));
    const other = new PresuDB(`test-${crypto.randomUUID()}`);
    await importAll(other, parseBackup(text));
    const p = (await other.presupuestos.get(id))!;
    expect(p.estado).toBe('firmado');
    expect(await verifyFirma(p.firma!)).toBe(true);
    expect(() => parseBackup('{}')).toThrow(/PresuFirma/);
    expect(() => parseBackup('no')).toThrow(/válida/);
    expect(() => parseBackup(JSON.stringify({ app: 'presufirma', schema: 99, presupuestos: [] }))).toThrow(/más nueva/);
  });
});
