/**
 * Firma a distancia sin servidor (mismo sistema que InmoAgente).
 *
 * 1. La empresa envía por WhatsApp un enlace con el presupuesto comprimido dentro.
 * 2. El cliente lo abre, lo revisa y lo firma con el dedo (o lo rechaza).
 * 3. Su móvil genera un enlace de vuelta con la firma (trazos) y la huella de lo que ha visto.
 * 4. La empresa abre ese enlace: su app comprueba que la huella coincide con lo enviado y lo guarda.
 *
 * Los datos van después del «#», así que nunca llegan al servidor de la web.
 */
import type { Point } from './signature';
import { validServerUrl } from './cloud';
import type { Firmante, Remoto, Snapshot } from './types';

const VERSION = 1;

// ---------- base64url + compresión ----------

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function packJson(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return bytesToBase64Url(await pipe(bytes, new CompressionStream('deflate-raw')));
}

export async function unpackJson(s: string): Promise<unknown> {
  const bytes = await pipe(base64UrlToBytes(s), new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ---------- trazos de la firma ----------

/** Trazos → enteros en medios píxeles, cada trazo como [x0, y0, dx1, dy1, …]; se saltan puntos a < 1 px. */
export function encodeStrokes(strokes: Point[][]): number[][] {
  return strokes.filter((s) => s.length > 0).map((s) => {
    const out: number[] = [];
    let px = 0;
    let py = 0;
    let lastKept: Point | null = null;
    s.forEach((p, i) => {
      const isLast = i === s.length - 1;
      if (lastKept && !isLast && Math.hypot(p.x - lastKept.x, p.y - lastKept.y) < 1) return;
      lastKept = p;
      const x = Math.round(p.x * 2);
      const y = Math.round(p.y * 2);
      out.push(x - px, y - py);
      px = x;
      py = y;
    });
    return out;
  });
}

export function decodeStrokes(enc: unknown): Point[][] {
  if (!Array.isArray(enc)) throw new RemoteError('La firma del enlace está dañada.');
  return enc.map((s) => {
    if (!Array.isArray(s) || s.length < 2 || s.length % 2 !== 0 || !s.every((n) => Number.isInteger(n)))
      throw new RemoteError('La firma del enlace está dañada.');
    const pts: Point[] = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i < s.length; i += 2) {
      x += s[i] as number;
      y += s[i + 1] as number;
      pts.push({ x: x / 2, y: y / 2 });
    }
    return pts;
  });
}

// ---------- comprobación del presupuesto recibido ----------

const isStr = (v: unknown): v is string => typeof v === 'string';
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);

function validSnapshot(s: unknown): s is Snapshot {
  if (!s || typeof s !== 'object') return false;
  const o = s as Record<string, unknown>;
  const e = o.empresa as Record<string, unknown> | undefined;
  const c = o.cliente as Record<string, unknown> | undefined;
  const ob = o.obra as Record<string, unknown> | undefined;
  return isStr(o.numero) && isStr(o.fecha) && /^\d{4}-\d{2}-\d{2}$/.test(o.fecha) && isInt(o.validezDias)
    && !!e && ['nombreComercial', 'titular', 'nif', 'direccion', 'localidad', 'telefono', 'email'].every((k) => isStr(e[k]))
    && !!c && ['nombre', 'nif', 'telefono', 'email', 'direccion'].every((k) => isStr(c[k]))
    && !!ob && isStr(ob.titulo) && isStr(ob.direccion)
    && Array.isArray(o.partidas) && (o.partidas.length > 0 || o.pdf !== undefined)
    && o.partidas.every((p: Record<string, unknown>) => p && isStr(p.concepto) && isInt(p.cantidadMilli) && isStr(p.unidad) && isInt(p.precioCents))
    && typeof o.ivaPct === 'number' && isStr(o.condiciones)
    && (o.pdf === undefined || validPdf(o.pdf));
}

function validPdf(p: unknown): boolean {
  const o = p as Record<string, unknown> | null;
  return !!o && isStr(o.sha256) && /^[0-9a-f]{64}$/.test(o.sha256) && isStr(o.nombre) && isInt(o.paginas) && isInt(o.totalCents);
}

// ---------- enlaces ----------

export class RemoteError extends Error {}

/** Lo que viaja al cliente. */
export interface SignLinkData {
  envioId: string;
  snapshot: Snapshot;
  /** Dónde está el PDF cifrado y su clave (solo presupuestos en PDF). */
  remoto?: Remoto;
}

/** Lo que vuelve a la empresa: firma o rechazo. */
export type ReturnLinkData =
  | { tipo: 'firma'; envioId: string; at: string; hash: string; firmante: Firmante; strokes: Point[][]; dispositivo: string }
  | { tipo: 'rechazo'; envioId: string; at: string; hash: string; firmante: Firmante; motivo: string; dispositivo: string };

/** Dirección de la app (sin «#»). */
export function appBaseUrl(): string {
  return location.origin + location.pathname;
}

export async function makeSignLink(envioId: string, snapshot: Snapshot, remoto?: Remoto, base = appBaseUrl()): Promise<string> {
  const f = remoto ? { f: { u: remoto.server, i: remoto.fileId, k: remoto.key } } : {};
  return `${base}#/firmar?d=${await packJson({ v: VERSION, i: envioId, s: snapshot, ...f })}`;
}

export async function readSignLink(d: string): Promise<SignLinkData> {
  let raw: Record<string, unknown>;
  try {
    raw = (await unpackJson(d)) as Record<string, unknown>;
  } catch {
    throw new RemoteError('El enlace está incompleto o dañado. Pida a la empresa que se lo vuelva a enviar.');
  }
  if (!raw || raw.v !== VERSION || !isStr(raw.i) || !validSnapshot(raw.s))
    throw new RemoteError('El enlace no es válido. Pida a la empresa que se lo vuelva a enviar.');
  if (!raw.s.pdf) return { envioId: raw.i, snapshot: raw.s };
  const f = raw.f as Record<string, unknown> | undefined;
  if (!f || !isStr(f.u) || !validServerUrl(f.u) || !isStr(f.i) || !/^[a-f0-9]{40}$/.test(f.i) || !isStr(f.k) || !/^[A-Za-z0-9_-]{43}$/.test(f.k))
    throw new RemoteError('El enlace no es válido. Pida a la empresa que se lo vuelva a enviar.');
  return { envioId: raw.i, snapshot: raw.s, remoto: { server: f.u, fileId: f.i, key: f.k } };
}

export async function makeReturnLink(r: ReturnLinkData, base = appBaseUrl()): Promise<string> {
  const common = { v: VERSION, t: r.tipo === 'firma' ? 'f' : 'r', i: r.envioId, s: r.at, h: r.hash, n: r.firmante.nombre, dn: r.firmante.dni, u: r.dispositivo.slice(0, 200) };
  const extra = r.tipo === 'firma' ? { k: encodeStrokes(r.strokes) } : { m: r.motivo.slice(0, 500) };
  return `${base}#/recibir?d=${await packJson({ ...common, ...extra })}`;
}

export async function readReturnLink(d: string): Promise<ReturnLinkData> {
  let raw: Record<string, unknown>;
  try {
    raw = (await unpackJson(d)) as Record<string, unknown>;
  } catch {
    throw new RemoteError('El enlace de respuesta está incompleto o dañado.');
  }
  if (!raw || raw.v !== VERSION || (raw.t !== 'f' && raw.t !== 'r') || !isStr(raw.i) || !isStr(raw.s) || Number.isNaN(Date.parse(raw.s))
    || !isStr(raw.h) || !/^[0-9a-f]{64}$/.test(raw.h) || !isStr(raw.n) || !isStr(raw.dn))
    throw new RemoteError('El enlace de respuesta no es válido.');
  const base = { envioId: raw.i, at: raw.s, hash: raw.h, firmante: { nombre: raw.n, dni: raw.dn }, dispositivo: isStr(raw.u) ? raw.u : '' };
  if (raw.t === 'f') return { tipo: 'firma', ...base, strokes: decodeStrokes(raw.k) };
  return { tipo: 'rechazo', ...base, motivo: isStr(raw.m) ? raw.m : '' };
}

/** Saca el dato «d» de un enlace pegado (o del texto de un mensaje que lo contenga). */
export function extractLinkData(text: string): { route: 'firmar' | 'recibir'; d: string } | null {
  const m = /#\/(firmar|recibir)\?(?:[^\s#]*&)?d=([A-Za-z0-9_-]+)/.exec(text.trim());
  return m ? { route: m[1] as 'firmar' | 'recibir', d: m[2] } : null;
}

// ---------- WhatsApp ----------

/** Teléfono español o internacional → solo dígitos con prefijo de país, como pide wa.me. */
export function waPhone(tel: string): string {
  let d = tel.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  d = d.replace(/\D/g, '');
  if (/^[6789]\d{8}$/.test(d)) d = '34' + d;
  return d;
}

/** Abre WhatsApp con el mensaje escrito (y el chat de ese teléfono, si lo hay). */
export function waUrl(tel: string, text: string): string {
  return `https://wa.me/${waPhone(tel)}?text=${encodeURIComponent(text)}`;
}
