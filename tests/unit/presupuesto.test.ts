import { describe, expect, it } from 'vitest';
import { addDays, isDateOnly, isExpired, todayMadrid, validUntil } from '../../src/lib/dates';
import { buildSnapshot, checkFirmanteDni, nextNumeroFrom, validatePresupuesto } from '../../src/lib/presupuesto';
import { canonicalSnapshot, textHash } from '../../src/lib/hash';
import { empresa, input } from './fixtures';

describe('numeración', () => {
  it('sigue la serie del año', () => {
    expect(nextNumeroFrom([], 2026)).toBe('2026-001');
    expect(nextNumeroFrom(['2026-001', '2026-009', '2025-120', 'OBRA-7'], 2026)).toBe('2026-010');
    expect(nextNumeroFrom(['2026-999'], 2026)).toBe('2026-1000');
    expect(nextNumeroFrom(['2026-005'], 2027)).toBe('2027-001');
  });
});

describe('validación', () => {
  it('un presupuesto correcto no da errores', () => {
    expect(validatePresupuesto(input())).toEqual({});
  });
  it('detecta lo que falta', () => {
    const p = { ...input(), numero: ' ', cliente: { ...input().cliente, nombre: '', nif: '12345678A' }, obra: { titulo: '', direccion: '' }, partidas: [] };
    const e = validatePresupuesto(p);
    expect(Object.keys(e).sort()).toEqual(['clienteNif', 'clienteNombre', 'numero', 'obraTitulo', 'partidas']);
  });
  it('número repetido, partida sin concepto, total negativo, fecha mala', () => {
    const p = input();
    p.partidas.push({ id: 'c', concepto: '', cantidadMilli: 1000, unidad: 'ud', precioCents: -100_000 });
    p.fecha = '2026-02-30';
    const e = validatePresupuesto(p, ['2026-001']);
    expect(e.numero).toMatch(/otro presupuesto/);
    expect(e['partida-2']).toBeDefined();
    expect(e.partidas).toMatch(/negativo/);
    expect(e.fecha).toBeDefined();
  });
  it('documento de quien firma', () => {
    expect(checkFirmanteDni('')).toBeUndefined();
    expect(checkFirmanteDni('12345678Z')).toBeUndefined();
    expect(checkFirmanteDni('12345678A')).toMatch(/no válido/);
    expect(checkFirmanteDni('PAB123456')).toBeUndefined(); // pasaporte
  });
});

describe('fechas', () => {
  it('validez y caducidad en hora de Madrid', () => {
    expect(addDays('2026-12-20', 30)).toBe('2027-01-19');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(validUntil('2026-12-03', 30)).toBe('2027-01-02');
    // 2 de enero a las 23:30 en Madrid sigue siendo válido; el 3 a las 00:30 (23:30 UTC del 2) ya no.
    expect(isExpired('2026-12-03', 30, new Date('2027-01-02T22:30:00Z'))).toBe(false);
    expect(isExpired('2026-12-03', 30, new Date('2027-01-02T23:30:00Z'))).toBe(true);
    expect(todayMadrid(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(isDateOnly('2026-13-01')).toBe(false);
  });
});

describe('copia congelada y huella', () => {
  it('limpia espacios y no incluye ids internos', () => {
    const p = input();
    p.cliente.nombre = '  Ana Pérez ';
    p.cliente.nif = '12345678z';
    const s = buildSnapshot(p, empresa);
    expect(s.cliente.nombre).toBe('Ana Pérez');
    expect(s.cliente.nif).toBe('12345678Z');
    expect(s.partidas[0]).not.toHaveProperty('id');
  });
  it('la huella no depende del orden de los campos y cambia con cualquier dato', async () => {
    const s = buildSnapshot(input(), empresa);
    const f = { nombre: 'Ana Pérez', dni: '12345678Z' };
    const shuffled = Object.fromEntries(Object.entries(s).reverse()) as typeof s;
    expect(JSON.stringify(canonicalSnapshot(shuffled))).toBe(JSON.stringify(canonicalSnapshot(s)));
    const h = await textHash(s, f);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    const changed = { ...s, partidas: s.partidas.map((x, i) => (i === 1 ? { ...x, precioCents: x.precioCents + 1 } : x)) };
    expect(await textHash(changed, f)).not.toBe(h);
    expect(await textHash(s, { ...f, dni: '' })).not.toBe(h);
  });
});
