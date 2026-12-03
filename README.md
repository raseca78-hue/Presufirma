# PresuFirma

Presupuestos de obra desde el móvil que el cliente **firma con el dedo**: a distancia, con un enlace por WhatsApp, o en persona.

**App:** https://raseca78-hue.github.io/presufirma/

## Cómo se usa
1. **Ajustes**: nombre de la empresa y teléfono de WhatsApp (a ese número te llegan las firmas). Opcional: tu firma, IVA y condiciones por defecto.
2. **Nuevo presupuesto**: cliente, obra y partidas (el total se calcula solo), **o «Adjuntar PDF»** con un presupuesto ya hecho y su total.
3. **Enviar para firmar** → se abre WhatsApp con el mensaje y el enlace. El cliente lo abre, firma y pulsa «Enviar firma».
4. Te llega su mensaje por WhatsApp: **abre el enlace** y el presupuesto queda firmado en tu app.
   - Si se abre en Safari y no lo encuentra (usas la app desde el icono de inicio): copia el mensaje y pégalo en **Inicio → Recibir firma**.
5. O pulsa **Firmar aquí, en persona** y deja que el cliente firme en tu móvil.
6. **PDF** para enviar o imprimir; **PDF firmado** con las firmas y el registro de firma.

## Servidor de PDF (Cloudflare)
Los presupuestos en PDF se envían cifrados a un Worker de Cloudflare (carpeta `worker/`, Workers KV, plan gratuito).
- Se publica desde Cloudflare: Workers & Pages → Create → Import a repository → `presufirma`, directorio raíz `worker`.
- Su dirección (`https://presufirma-pdf.….workers.dev`) se pone en `VITE_PDF_SERVER` de `.github/workflows/pages.yml`.
- El primer móvil que sube un PDF queda vinculado (Ajustes → «Envío de PDF a distancia» muestra su clave para usarla en otro móvil).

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
Cada `git push` a `main` publica en GitHub Pages (`.github/workflows/pages.yml`).
