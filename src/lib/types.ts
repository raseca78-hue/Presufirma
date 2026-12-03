/** Datos de la empresa que aparecen en el presupuesto. */
export interface Empresa {
  nombreComercial: string;
  titular: string;
  nif: string;
  direccion: string;
  localidad: string;
  telefono: string;
  email: string;
}

export interface Settings extends Empresa {
  id: 'empresa';
  /** IVA por defecto de los presupuestos nuevos (%). */
  ivaPct: number;
  /** Días de validez por defecto. */
  validezDias: number;
  /** Condiciones por defecto (forma de pago, plazos, garantía…). */
  condiciones: string;
  /** Firma de la empresa guardada una vez; se añade a los presupuestos firmados. */
  firmaEmpresaPng?: string;
}

export interface Cliente {
  nombre: string;
  nif: string;
  telefono: string;
  email: string;
  direccion: string;
}

export interface Obra {
  titulo: string;
  direccion: string;
}

export interface Partida {
  id: string;
  concepto: string;
  /** Cantidad en milésimas (12,5 m² → 12500). */
  cantidadMilli: number;
  unidad: string;
  /** Precio unitario en céntimos (puede ser negativo para un descuento). */
  precioCents: number;
}

export type Estado = 'borrador' | 'enviado' | 'firmado' | 'rechazado';

/**
 * Copia congelada de lo que ve y firma el cliente. Es lo que viaja en el enlace
 * y lo que se guarda dentro de un presupuesto firmado.
 */
export interface Snapshot {
  numero: string;
  /** Fecha del presupuesto, AAAA-MM-DD. */
  fecha: string;
  validezDias: number;
  empresa: Empresa;
  cliente: Cliente;
  obra: Obra;
  partidas: Omit<Partida, 'id'>[];
  ivaPct: number;
  condiciones: string;
}

export interface Firmante {
  nombre: string;
  dni: string;
}

/** Envío a distancia pendiente de firma. */
export interface Envio {
  id: string;
  at: string;
  telefono: string;
  snapshot: Snapshot;
}

export interface Firma {
  signedAt: string;
  firmante: Firmante;
  firmaPng: string;
  firmaEmpresaPng?: string;
  /** Firmado en el móvil del cliente con un enlace. */
  remota: boolean;
  dispositivo: string;
  /** Envío del que viene (firma a distancia): para no guardarla dos veces. */
  envioId?: string;
  enviadoAt?: string;
  enviadoA?: string;
  snapshot: Snapshot;
  consentimiento: true;
  /** SHA-256 de todo lo firmado (ver lib/hash.ts). */
  huella: string;
}

export interface Rechazo {
  at: string;
  motivo: string;
  remota: boolean;
  envioId?: string;
}

export interface Presupuesto {
  id: string;
  numero: string;
  fecha: string;
  validezDias: number;
  cliente: Cliente;
  obra: Obra;
  partidas: Partida[];
  ivaPct: number;
  condiciones: string;
  estado: Estado;
  envio?: Envio;
  firma?: Firma;
  rechazo?: Rechazo;
  /** Nota interna; nunca sale en el presupuesto ni en el PDF. */
  notaPrivada: string;
  createdAt: string;
  updatedAt: string;
}

export const ESTADO_LABEL: Record<Estado, string> = {
  borrador: 'Borrador',
  enviado: 'Esperando firma',
  firmado: 'Firmado',
  rechazado: 'Rechazado',
};

export const UNIDADES = ['ud', 'm²', 'm³', 'ml', 'm', 'kg', 't', 'h', 'PA', 'día', 'mes'] as const;
