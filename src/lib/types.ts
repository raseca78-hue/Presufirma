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
  /** Clave de este móvil para subir PDF cifrados al servidor (se crea sola la primera vez). */
  claveServidor?: string;
}

/** PDF propio adjuntado como presupuesto (en lugar de escribir partidas). */
export interface PdfAdjunto {
  /** Id del archivo en la tabla `archivos`. */
  fileId: string;
  /** SHA-256 de los bytes exactos del PDF. */
  sha256: string;
  nombre: string;
  bytes: number;
  paginas: number;
}

/** Lo que firma el cliente de un PDF adjunto: su huella, no el archivo. */
export interface SnapshotPdf {
  sha256: string;
  nombre: string;
  paginas: number;
  /** Importe total con IVA que figura en el PDF (lo indica la empresa). */
  totalCents: number;
}

export interface Archivo {
  id: string;
  blob: Blob;
  createdAt: string;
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
  /** Presupuesto en PDF adjunto: entonces no hay partidas. */
  pdf?: SnapshotPdf;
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
  /** PDF subido cifrado al servidor (solo presupuestos en PDF). */
  remoto?: Remoto;
}

export interface Remoto {
  server: string;
  fileId: string;
  /** Clave AES-GCM en base64url. Solo existe aquí y en el enlace del cliente. */
  key: string;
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
  /** Presupuesto en PDF adjunto (en lugar de partidas). */
  pdf?: PdfAdjunto;
  /** Total con IVA de un presupuesto en PDF. */
  totalPdfCents?: number;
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
