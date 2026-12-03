# Arquitectura — PresuFirma v1.0

Misma base que InmoAgente, probada en producción.

- **Vite + React + TypeScript (strict)**, PWA instalable (vite-plugin-pwa, aviso de versión nueva), **HashRouter** (funciona en GitHub Pages).
- **Dexie (IndexedDB)**: sin servidor ni coste.
- **jsPDF**: PDF generado en el propio móvil.
- Firma: lienzo propio con eventos de puntero.

## Datos (esquema v1)
| Tabla | Contenido |
|---|---|
| `settings` | `id='empresa'`, datos de empresa, IVA y validez por defecto, condiciones, firma de la empresa |
| `presupuestos` | número, fecha, validez, cliente, obra, partidas (cantidad en milésimas, precio en céntimos), IVA, condiciones, estado, `envio?`, `firma?`, `rechazo?`, nota privada |

Estados: `borrador → enviado → firmado | rechazado`. Editar un enviado o rechazado lo devuelve a borrador.

**Snapshot**: copia congelada de lo que ve el cliente (con los datos de la empresa). Viaja en el enlace, se guarda en `envio` y en `firma`.

## Firma a distancia sin servidor (`lib/remote.ts`)
1. `envio = { id, snapshot }` → JSON → deflate → base64url → `…/#/firmar?d=…`
2. El cliente firma → `#/recibir?d=` con id del envío, fecha, nombre/DNI, trazos de la firma y `SHA-256(snapshot + firmante)`.
3. La empresa abre el enlace: busca el envío por id, recalcula la huella con su copia y solo guarda si coincide.
4. `firma.huella` = SHA-256 de todo el registro (`lib/hash.ts`); se comprueba al abrir el presupuesto.

## Presupuestos en PDF (v1.1, esquema v2)
- Tabla `archivos` (id, blob, createdAt). El presupuesto guarda `pdf` (fileId, sha256, nombre, bytes, páginas) y `totalPdfCents`; sin partidas.
- El snapshot lleva `pdf: { sha256, nombre, paginas, totalCents }`, que entra en la huella.
- Envío: el PDF se cifra en el móvil (AES-GCM 256) y se sube al Worker (`worker/`, Cloudflare Workers + KV). El enlace lleva `{ servidor, id, clave }`. El cliente lo descarga, lo descifra y comprueba el SHA-256 antes de dejar firmar.
- El Worker solo acepta subidas de la clave del primer móvil que lo usa (guarda su SHA-256). Los PDF caducan a los 120 días y la app los borra al anular o cambiar el envío.
- Visor: pdf.js (build legacy, para iPhone antiguos). PDF firmado: pdf-lib une las páginas originales y la hoja de aceptación de jsPDF.

## Carpetas
```
src/lib/        lógica pura: dinero, fechas, reglas del presupuesto, huellas, enlaces, PDF
src/db/         Dexie: esquema, operaciones, copia de seguridad
src/components/ vista del presupuesto, formulario de firma, lienzo, campos
src/screens/    Inicio, Lista, Editor, Detalle, Enviar, Firmar en persona, Firma del cliente, Recibir, Ajustes
tests/unit      Vitest (lógica y base de datos)
tests/e2e       Playwright (390×844), con el Worker en local (wrangler dev)
worker/         servidor de PDF cifrados; wrangler.toml publica app + servidor en un Worker
```
