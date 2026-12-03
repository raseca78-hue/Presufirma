import { describe, expect, it } from 'vitest';
import {
  centsToInput, computeTotals, formatCents, formatQty, lineTotalCents, milliToInput, parseEurosToCents, parseIvaPct, parseQuantityToMilli,
} from '../../src/lib/money';

describe('precios', () => {
  it('formato español y punto decimal', () => {
    expect(parseEurosToCents('1.250,50')).toEqual({ ok: true, value: 125050 });
    expect(parseEurosToCents('1250.5')).toEqual({ ok: true, value: 125050 });
    expect(parseEurosToCents('250.000')).toEqual({ ok: true, value: 25_000_000 });
    expect(parseEurosToCents('35')).toEqual({ ok: true, value: 3500 });
    expect(parseEurosToCents('0')).toEqual({ ok: true, value: 0 });
    expect(parseEurosToCents(' 12,3 € ')).toEqual({ ok: true, value: 1230 });
  });
  it('rechaza lo que no es un precio', () => {
    for (const bad of ['', 'abc', '1,2,3', '1,234', '12.345,6.7', '1.2.3', '--5']) expect(parseEurosToCents(bad).ok, bad).toBe(false);
    expect(parseEurosToCents('-5').ok).toBe(false);
    expect(parseEurosToCents('10000000,01').ok).toBe(false);
    expect(parseEurosToCents('10000000').ok).toBe(true);
  });
  it('negativos solo para descuentos', () => {
    expect(parseEurosToCents('-150,25', { allowNegative: true })).toEqual({ ok: true, value: -15025 });
    expect(parseEurosToCents('-0', { allowNegative: true })).toEqual({ ok: true, value: 0 });
  });
  it('vuelta al campo', () => {
    expect(centsToInput(125050)).toBe('1250,50');
    expect(centsToInput(100000)).toBe('1000');
    expect(centsToInput(-505)).toBe('-5,05');
    expect(centsToInput(0)).toBe('0');
  });
});

describe('cantidades', () => {
  it('hasta 3 decimales', () => {
    expect(parseQuantityToMilli('12,5')).toEqual({ ok: true, value: 12500 });
    expect(parseQuantityToMilli('0,125')).toEqual({ ok: true, value: 125 });
    expect(parseQuantityToMilli('1.000')).toEqual({ ok: true, value: 1_000_000 });
    expect(parseQuantityToMilli('3')).toEqual({ ok: true, value: 3000 });
  });
  it('rechaza cero, negativos y basura', () => {
    for (const bad of ['', '0', '0,000', '-1', '1,2345', 'x', '1000000']) expect(parseQuantityToMilli(bad).ok, bad).toBe(false);
  });
  it('formato', () => {
    expect(formatQty(12500)).toBe('12,5');
    expect(formatQty(1_234_500)).toBe('1.234,5');
    expect(milliToInput(12500)).toBe('12,5');
    expect(milliToInput(125)).toBe('0,125');
    expect(milliToInput(3000)).toBe('3');
  });
});

describe('importes', () => {
  it('cantidad × precio redondeado al céntimo', () => {
    expect(lineTotalCents(12500, 3550)).toBe(44375); // 12,5 × 35,50 = 443,75
    expect(lineTotalCents(333, 1000)).toBe(333); // 0,333 × 10 = 3,33
    expect(lineTotalCents(1005, 1)).toBe(1); // 0,01005 → 0,01
    expect(lineTotalCents(500, 1)).toBe(1); // 0,005 → 0,01 (mitad hacia arriba)
    expect(lineTotalCents(500, -1)).toBe(-1);
  });
  it('sin desbordar con valores enormes', () => {
    expect(lineTotalCents(999_999_999, 1_000_000_000)).toBe(999_999_999_000_000);
    expect(Number.isSafeInteger(lineTotalCents(999_999_999, 1_000_000_000))).toBe(true);
  });
  it('totales con IVA', () => {
    const t = computeTotals([{ cantidadMilli: 12500, precioCents: 3550 }, { cantidadMilli: 1000, precioCents: 120000 }, { cantidadMilli: 1000, precioCents: -5000 }], 21);
    expect(t).toEqual({ baseCents: 159375, ivaCents: 33469, totalCents: 192844 });
    expect(computeTotals([], 21)).toEqual({ baseCents: 0, ivaCents: 0, totalCents: 0 });
    expect(computeTotals([{ cantidadMilli: 1000, precioCents: 10000 }], 0).ivaCents).toBe(0);
    expect(computeTotals([{ cantidadMilli: 1000, precioCents: 10000 }], 10).totalCents).toBe(11000);
  });
  it('formato en euros', () => {
    expect(formatCents(192844)).toBe('1.928,44 €');
    expect(formatCents(-5000)).toBe('-50,00 €');
    expect(formatCents(100)).toBe('1,00 €');
  });
  it('IVA', () => {
    expect(parseIvaPct('21')).toEqual({ ok: true, value: 21 });
    expect(parseIvaPct('10 %')).toEqual({ ok: true, value: 10 });
    expect(parseIvaPct('0')).toEqual({ ok: true, value: 0 });
    expect(parseIvaPct('5,5')).toEqual({ ok: true, value: 5.5 });
    for (const bad of ['', '-1', '100', 'x']) expect(parseIvaPct(bad).ok, bad).toBe(false);
  });
});
