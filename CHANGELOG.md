# Cambios

## 1.2.0 — 04/12/2026
- **Enviar PDF para firmar** en Inicio: eliges el PDF y en una sola pantalla pones cliente y WhatsApp; con un botón se sube cifrado y se abre WhatsApp con el enlace. También «Firmar aquí, en persona».
- El **total se lee solo del PDF** (la línea «Total» con el importe mayor). Se puede corregir antes de enviar.
- Número, fecha y validez se ponen solos y el nombre de la obra sale del nombre del archivo. Todo se puede cambiar después desde el presupuesto.
- El presupuesto con partidas sigue en «Nuevo presupuesto con partidas».

## 1.1.0 — 03/12/2026
- **Presupuestos en PDF**: además de escribir partidas, puedes adjuntar un presupuesto ya hecho (PresupuestObra, Word, Excel…) en PDF e indicar su total.
- El cliente ve el PDF entero en su móvil y firma su aceptación, a distancia o en persona.
- El PDF se sube **cifrado** a tu servidor de Cloudflare (carpeta `worker/`); la clave solo va en el enlace del cliente. Se borra del servidor al anular o cambiar el envío y caduca a los 120 días.
- La firma queda ligada a la huella SHA-256 del PDF exacto. El PDF firmado son las páginas originales (con un pie que remite a la firma) más una hoja de aceptación con las firmas y el registro.
- Ajustes: comprobar la conexión con el servidor y usar la misma clave en otro móvil.
- Base de datos v2 con migración automática; las copias de seguridad incluyen los PDF.

## 1.0.0 — 03/12/2026
Primera versión.
- Presupuestos con partidas, descuentos, IVA, validez y condiciones. Numeración automática por año.
- Envío por WhatsApp con firma a distancia en el móvil del cliente, sin servidor. El cliente también puede rechazarlo con un motivo.
- Firma en persona en el móvil de la empresa.
- Comprobación con huella SHA-256 de que lo firmado es exactamente lo enviado; los firmados no se pueden cambiar ni borrar.
- PDF sin firmar y firmado (con registro de firma); copia en PDF para el cliente.
- Recuperación de lo escrito si sales del editor sin guardar; autocompletado de clientes.
- Copia de seguridad, borrado total, funciona sin conexión e instalable (PWA).
