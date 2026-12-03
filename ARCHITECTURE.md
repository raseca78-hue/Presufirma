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

## Carpetas
```
src/lib/        lógica pura: dinero, fechas, reglas del presupuesto, huellas, enlaces, PDF
src/db/         Dexie: esquema, operaciones, copia de seguridad
src/components/ vista del presupuesto, formulario de firma, lienzo, campos
src/screens/    Inicio, Lista, Editor, Detalle, Enviar, Firmar en persona, Firma del cliente, Recibir, Ajustes
tests/unit      Vitest (lógica y base de datos)
tests/e2e       Playwright (390×844)
```
