import { describe, expect, it } from 'vitest';
import { guessTotalCents } from '../../src/lib/pdftotal';

describe('total leído del PDF', () => {
  it('se queda con el total final, no con la base, el IVA ni los capítulos', () => {
    const lines = [
      'Capítulo 1 Demoliciones', 'Total capítulo 1 1.200,00 €',
      'Capítulo 2 Alicatados', 'Total capítulo 2 9.130,58 €',
      'Subtotal 10.330,58 €', 'Base imponible 10.330,58', 'IVA 21,00 % 2.169,42', 'TOTAL PRESUPUESTO 12.500,00 €',
    ];
    expect(guessTotalCents(lines)).toBe(1_250_000);
  });
  it('importe en la línea siguiente (tablas)', () => {
    expect(guessTotalCents(['TOTAL (IVA incluido)', '3.025,00 €'])).toBe(302_500);
  });
  it('no confunde porcentajes ni números sin decimales', () => {
    expect(guessTotalCents(['Total IVA 21,00 %', 'Total 2026 m2'])).toBeUndefined();
    expect(guessTotalCents(['Total 980,50'])).toBe(98_050);
  });
  it('sin la palabra total no adivina', () => {
    expect(guessTotalCents(['Importe 1.000,00', 'Fecha 03/12/2026'])).toBeUndefined();
    expect(guessTotalCents([])).toBeUndefined();
  });
});
