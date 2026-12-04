# PresuFirma

Presupuestos de obra desde el móvil que el cliente **firma con el dedo**: a distancia, con un enlace por WhatsApp, o en persona.

**App:** https://presufirma.aulavia.workers.dev

## Cómo se usa
1. **Ajustes**: nombre de la empresa y teléfono de WhatsApp (a ese número te llegan las firmas). Opcional: tu firma, IVA y condiciones por defecto.
2. **Enviar PDF para firmar** (lo más rápido): eliges el PDF, pones cliente y WhatsApp (el total se lee del PDF) y pulsas enviar. O **Nuevo presupuesto con partidas**: cliente, obra y partidas (el total se calcula solo).
3. **Enviar para firmar** → se abre WhatsApp con el mensaje y el enlace. El cliente lo abre, firma y pulsa «Enviar firma».
4. Te llega su mensaje por WhatsApp: **abre el enlace** y el presupuesto queda firmado en tu app.
   - Si se abre en Safari y no lo encuentra (usas la app desde el icono de inicio): copia el mensaje y pégalo en **Inicio → Recibir firma**.
5. O pulsa **Firmar aquí, en persona** y deja que el cliente firme en tu móvil.
6. **PDF** para enviar o imprimir; **PDF firmado** con las firmas y el registro de firma.

## Publicación (Cloudflare)
Un solo Worker de Cloudflare (`wrangler.toml`) sirve la app (`dist/`) y el servidor de PDF cifrados (`worker/src/index.ts`, Workers KV, plan gratuito).
- Cloudflare está conectado al repositorio: **cada push a `main` se publica solo** (npm run build + wrangler deploy).
- El primer móvil que sube un PDF queda vinculado al servidor (Ajustes → «Envío de PDF a distancia» muestra su clave para usarla en otro móvil).
- Hay también una copia en GitHub Pages (`.github/workflows/pages.yml`) que usa el mismo servidor.

## Instalar en el iPhone
Abre la dirección en Safari → Compartir → «Añadir a pantalla de inicio».

## Copia de seguridad
Todo se guarda solo en el móvil. En Ajustes → «Descargar copia de seguridad» y guárdala en iCloud Drive. Para recuperarla: «Restaurar copia».

## Desarrollo (VS Code en el Mac)
```bash
npm install
npm run dev        # http://localhost:5173
npm test           # tests unitarios
npm run e2e        # recorridos completos con Playwright (necesita Chrome)
npm run build
```
Cada `git push` a `main` publica en Cloudflare (y en GitHub Pages, si está activado).
