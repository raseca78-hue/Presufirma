import type { PresupuestoInput } from '../../src/lib/presupuesto';
import type { Empresa } from '../../src/lib/types';

export const empresa: Empresa = {
  nombreComercial: 'Construcciones Ejemplo', titular: 'Rafael Prueba', nif: 'B12345674', direccion: 'Calle Mayor 1',
  localidad: 'Tahivilla', telefono: '600 000 000', email: 'obras@ejemplo.es',
};

export const input = (): PresupuestoInput => ({
  numero: '2026-001', fecha: '2026-12-03', validezDias: 30,
  cliente: { nombre: 'Ana Pérez', nif: '12345678Z', telefono: '611222333', email: 'ana@ejemplo.es', direccion: 'Calle Sol 2' },
  obra: { titulo: 'Reforma de baño', direccion: 'Calle Sol 2, Tarifa' },
  partidas: [
    { id: 'a', concepto: 'Demolición de alicatado', cantidadMilli: 12500, unidad: 'm²', precioCents: 1800 },
    { id: 'b', concepto: 'Plato de ducha', cantidadMilli: 1000, unidad: 'ud', precioCents: 45000 },
  ],
  ivaPct: 10, condiciones: 'Pago 50/50.',
});
