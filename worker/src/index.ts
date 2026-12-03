/**
 * Servidor mínimo de PresuFirma (Cloudflare Worker + KV). Sirve también la app (carpeta dist).
 *
 * - POST   /pdf        (Authorization: Bearer <clave>)  cuerpo = PDF cifrado → { id }
 * - GET    /pdf/:id    → PDF cifrado (cualquiera con el enlace; sin la clave del enlace no se puede leer)
 * - DELETE /pdf/:id    (Authorization)                  → borra
 * - GET    /estado     (Authorization opcional)         → { ok, reclamado, tuyo }
 *
 * La primera clave que sube un PDF queda como dueña del servidor (se guarda solo su SHA-256).
 * Después, solo esa clave puede subir o borrar.
 */
export interface Env {
  PDFS: KVNamespace;
  ASSETS: Fetcher;
  ALLOWED_ORIGINS: string;
  TTL_DAYS: string;
}

const MAX_BYTES = 20 * 1024 * 1024;
const OWNER_KEY = 'owner';

async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

/** 'ok' si la clave es la dueña (o reclama el servidor si aún no tiene dueño), 'no' si no. */
async function authorize(req: Request, env: Env, claim: boolean): Promise<'ok' | 'no'> {
  const m = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.headers.get('Authorization') ?? '');
  if (!m) return 'no';
  const h = await sha256Hex(m[1]);
  const owner = await env.PDFS.get(OWNER_KEY);
  if (owner) return owner === h ? 'ok' : 'no';
  if (!claim) return 'no';
  await env.PDFS.put(OWNER_KEY, h);
  return 'ok';
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '');

    try {
      if (path === '/estado' && req.method === 'GET') {
        const owner = await env.PDFS.get(OWNER_KEY);
        const tuyo = owner ? (await authorize(req, env, false)) === 'ok' : false;
        return json({ ok: true, reclamado: !!owner, tuyo }, 200, h);
      }

      if (path === '/pdf' && req.method === 'POST') {
        if ((await authorize(req, env, true)) !== 'ok') return json({ error: 'Clave no válida.' }, 401, h);
        const len = Number(req.headers.get('Content-Length') ?? '0');
        if (len > MAX_BYTES) return json({ error: 'El PDF es demasiado grande.' }, 413, h);
        const body = await req.arrayBuffer();
        if (body.byteLength === 0) return json({ error: 'Archivo vacío.' }, 400, h);
        if (body.byteLength > MAX_BYTES) return json({ error: 'El PDF es demasiado grande.' }, 413, h);
        const id = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
        const ttl = Math.max(1, Number(env.TTL_DAYS) || 120) * 86400;
        await env.PDFS.put(`pdf:${id}`, body, { expirationTtl: ttl });
        return json({ id }, 201, h);
      }

      const m = /^\/pdf\/([a-f0-9]{40})$/.exec(path);
      if (m && req.method === 'GET') {
        const data = await env.PDFS.get(`pdf:${m[1]}`, 'arrayBuffer');
        if (!data) return json({ error: 'No encontrado o caducado.' }, 404, h);
        return new Response(data, { status: 200, headers: { ...h, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=3600' } });
      }
      if (m && req.method === 'DELETE') {
        if ((await authorize(req, env, false)) !== 'ok') return json({ error: 'Clave no válida.' }, 401, h);
        await env.PDFS.delete(`pdf:${m[1]}`);
        return json({ ok: true }, 200, h);
      }
      if (path === '/pdf' || path.startsWith('/pdf/') || path === '/estado') return json({ error: 'No encontrado.' }, 404, h);
      // Cualquier otra ruta es la app.
      return env.ASSETS.fetch(req);
    } catch {
      return json({ error: 'Error del servidor.' }, 500, h);
    }
  },
};
