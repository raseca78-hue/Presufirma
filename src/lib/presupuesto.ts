/** Reglas puras del presupuesto (sin base de datos ni interfaz). */
import { computeTotals } from './money';
import { isDateOnly } from './dates';
import { isValidNif } from './nif';
import type { Cliente, Empresa, Firmante, Presupuesto, Settings, Snapshot } from './types';

export const DEFAULT_CONDICIONES = [
  'Forma de pago: 40 % a la aceptación del presupuesto, 40 % a mitad de obra y 20 % a la finalización.',
  'El plazo de ejecución se acordará al aceptar el presupuesto.',
  'Cualquier trabajo no incluido en este presupuesto se valorará aparte antes de ejecutarlo.',
  'Los trabajos y materiales tienen la garantía que establece la ley.',
].join('\n');

export const EMPTY_CLIENTE: Cliente = { nombre: '', nif: '', telefono: '', email: '', direccion: '' };

/** Siguiente número del año: "2026-001", "2026-002"… (ignora números con otro formato). */
export function nextNumeroFrom(numeros: string[], year: number): string {
  let max = 0;
  const re = new RegExp(`^${year}-(\\d+)$`);
  for (const n of numeros) {
    const m = re.exec(n.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${year}-${String(max + 1).padStart(3, '0')}`;
}

export type PresupuestoInput = Pick<Presupuesto, 'numero' | 'fecha' | 'validezDias' | 'cliente' | 'obra' | 'partidas' | 'ivaPct' | 'condiciones' | 'pdf' | 'totalPdfCents'>;

/** Tamaño máximo del PDF adjunto. */
export const MAX_PDF_BYTES = 15 * 1024 * 1024;

export type Errors = Record<string, string>;

/** Errores del formulario, por campo. Vacío = se puede guardar. */
export function validatePresupuesto(p: PresupuestoInput, otrosNumeros: string[] = []): Errors {
  const e: Errors = {};
  if (!p.numero.trim()) e.numero = 'Indica el número del presupuesto.';
  else if (p.numero.trim().length > 30) e.numero = 'Número demasiado largo.';
  else if (otrosNumeros.some((n) => n.trim().toLowerCase() === p.numero.trim().toLowerCase())) e.numero = 'Ya hay otro presupuesto con este número.';
  if (!isDateOnly(p.fecha)) e.fecha = 'Fecha no válida.';
  if (!Number.isInteger(p.validezDias) || p.validezDias < 1 || p.validezDias > 365) e.validezDias = 'Entre 1 y 365 días.';
  if (!p.cliente.nombre.trim()) e.clienteNombre = 'Indica el nombre del cliente.';
  if (p.cliente.nif.trim() && !isValidNif(p.cliente.nif)) e.clienteNif = 'DNI, NIE o CIF no válido: revisa números y letra.';
  if (p.cliente.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.cliente.email.trim())) e.clienteEmail = 'Email no válido.';
  if (p.cliente.telefono.trim() && !/^\+?[\d\s()-]{9,20}$/.test(p.cliente.telefono.trim())) e.clienteTelefono = 'Teléfono no válido.';
  if (!p.obra.titulo.trim()) e.obraTitulo = 'Describe brevemente la obra (p. ej. «Reforma de baño»).';
  if (p.pdf) {
    if (p.partidas.length > 0) e.partidas = 'Un presupuesto en PDF no lleva partidas.';
    if (!p.pdf.sha256 || p.pdf.bytes <= 0) e.pdf = 'Adjunta el PDF del presupuesto.';
    else if (p.pdf.bytes > MAX_PDF_BYTES) e.pdf = 'El PDF pesa más de 15 MB.';
    if (p.totalPdfCents === undefined || !Number.isSafeInteger(p.totalPdfCents) || p.totalPdfCents <= 0) e.totalPdf = 'Indica el importe total del PDF (con IVA).';
    else if (p.totalPdfCents > 1_000_000_000_000_00) e.totalPdf = 'El total es demasiado grande.';
  } else {
    if (p.partidas.length === 0) e.partidas = 'Añade al menos una partida.';
    p.partidas.forEach((pt, i) => {
      if (!pt.concepto.trim()) e[`partida-${i}`] = 'Escribe el concepto de la partida.';
    });
  }
  if (p.partidas.length > 200) e.partidas = 'Máximo 200 partidas por presupuesto.';
  if (!p.pdf && p.partidas.length > 0) {
    const t = computeTotals(p.partidas, p.ivaPct);
    if (t.baseCents < 0) e.partidas = 'El total no puede ser negativo.';
    else if (t.totalCents > 1_000_000_000_000_00) e.partidas = 'El total es demasiado grande.';
  }
  if (p.condiciones.length > 5000) e.condiciones = 'Las condiciones son demasiado largas (máximo 5.000 caracteres).';
  return e;
}

export function empresaFrom(s: Settings): Empresa {
  return {
    nombreComercial: s.nombreComercial.trim(), titular: s.titular.trim(), nif: s.nif.trim().toUpperCase(),
    direccion: s.direccion.trim(), localidad: s.localidad.trim(), telefono: s.telefono.trim(), email: s.email.trim(),
  };
}

export function empresaReady(s: Settings): boolean {
  return s.nombreComercial.trim() !== '' && s.telefono.trim() !== '';
}

/** Copia congelada de lo que verá y firmará el cliente. */
export function buildSnapshot(p: PresupuestoInput, empresa: Empresa): Snapshot {
  const t = (s: string) => s.trim();
  return {
    numero: t(p.numero),
    fecha: p.fecha,
    validezDias: p.validezDias,
    empresa,
    cliente: { nombre: t(p.cliente.nombre), nif: t(p.cliente.nif).toUpperCase(), telefono: t(p.cliente.telefono), email: t(p.cliente.email), direccion: t(p.cliente.direccion) },
    obra: { titulo: t(p.obra.titulo), direccion: t(p.obra.direccion) },
    partidas: p.partidas.map((x) => ({ concepto: t(x.concepto), cantidadMilli: x.cantidadMilli, unidad: t(x.unidad), precioCents: x.precioCents })),
    ivaPct: p.pdf ? 0 : p.ivaPct,
    condiciones: p.condiciones.trim(),
    ...(p.pdf ? { pdf: { sha256: p.pdf.sha256, nombre: p.pdf.nombre.trim(), paginas: p.pdf.paginas, totalCents: p.totalPdfCents ?? 0 } } : {}),
  };
}

/** DNI/NIE con formato español: se comprueba la letra. Pasaportes u otros documentos se aceptan tal cual. */
export function checkFirmanteDni(dni: string): string | undefined {
  const v = dni.trim().toUpperCase().replace(/[\s.-]/g, '');
  if (!v) return undefined;
  if (v.length > 20) return 'Documento demasiado largo.';
  if (/^(\d{8}|[XYZ]\d{7})[A-Z]$/.test(v) && !isValidNif(v)) return 'DNI o NIE no válido: revisa números y letra.';
  return undefined;
}

export function cleanFirmante(f: Firmante): Firmante {
  return { nombre: f.nombre.trim().replace(/\s+/g, ' '), dni: f.dni.trim().toUpperCase().replace(/[\s.-]/g, '') };
}

/** Texto de aceptación que firma el cliente (también aparece en el PDF). */
export function textoAceptacion(s: Snapshot, totalFormateado: string): string {
  if (s.pdf) {
    return `Acepto el presupuesto nº ${s.numero} de ${s.empresa.nombreComercial} para «${s.obra.titulo}», contenido en el documento «${s.pdf.nombre}» (${s.pdf.paginas} ${s.pdf.paginas === 1 ? 'página' : 'páginas'}), por un total de ${totalFormateado} IVA incluido, con las condiciones que en él se indican.`;
  }
  return `Acepto el presupuesto nº ${s.numero} de ${s.empresa.nombreComercial} para «${s.obra.titulo}», por un total de ${totalFormateado}, con las condiciones indicadas.`;
}
