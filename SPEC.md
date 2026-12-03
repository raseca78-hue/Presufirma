# PresuFirma — especificación v1.0

**Objetivo:** hacer presupuestos de obra en el móvil y que el cliente los acepte con su firma, a distancia (enlace por WhatsApp) o en persona.

## Usuarios
- **Empresa** (Rafa, Construcciones Tahivilla, o cualquier autónomo): crea, envía y guarda los presupuestos. Usa la app instalada en su iPhone.
- **Cliente**: no instala nada. Abre el enlace, ve el presupuesto y firma o rechaza.

## Historias y criterios de aceptación
1. **Datos de la empresa.** Dado que no hay datos, cuando abro Inicio, entonces se me avisa; sin nombre y teléfono no se puede enviar (el teléfono es al que vuelve la firma). NIF y email se validan.
2. **Crear presupuesto.** Cliente (nombre obligatorio, NIF/teléfono/email validados), obra, partidas (concepto, cantidad con hasta 3 decimales, unidad, precio con 2 decimales; negativo = descuento), IVA, validez, condiciones. Número automático por año (2026-001…), editable y único. El total se ve en vivo. Los importes se calculan en céntimos sin errores de redondeo.
3. **No perder lo escrito.** Si salgo del editor sin guardar, al volver se recupera.
4. **Enviar para firmar.** Genera un enlace con el presupuesto dentro y abre WhatsApp con el mensaje escrito. Reenviar da el mismo enlace.
5. **Firma a distancia.** El cliente ve el presupuesto, pone nombre y DNI, marca la aceptación, firma con el dedo y pulsa «Enviar firma»: le vuelve a la empresa un enlace por WhatsApp. Al abrirlo, la app comprueba con una huella SHA-256 que lo firmado es exactamente lo enviado y lo guarda como firmado. Abrirlo dos veces no duplica.
6. **Rechazo.** El cliente puede rechazar con un motivo; la empresa lo ve y puede corregir y reenviar.
7. **Firma en persona.** El cliente firma en el móvil de la empresa.
8. **Presupuesto firmado.** Inmutable (ni se edita ni se borra), con registro de firma (fecha, modo, teléfono del envío, dispositivo, huellas) y comprobación de integridad. Se puede duplicar.
9. **Cambios después de enviar.** Editar o anular un envío invalida el enlace: una firma posterior no se guarda.
10. **Caducidad.** Pasada la validez, el cliente no puede firmar y se le ofrece pedir la renovación.
11. **PDF.** Sin firmar (con huecos para firmar a mano) y firmado (con firmas y registro). El cliente puede descargar su copia.
12. **Datos.** Todo en el móvil (IndexedDB), funciona sin conexión, copia de seguridad para exportar/importar y borrado total.

13. **Presupuesto en PDF (v1.1).** Dado un PDF hecho en otro programa, cuando lo adjunto e indico su total, entonces el cliente lo ve completo (todas las páginas), acepta ese total y firma. La firma queda ligada a la huella SHA-256 del PDF. Si el PDF cambia, no coincide. A distancia, el PDF viaja cifrado (AES-GCM 256) por el servidor de Cloudflare y la clave solo está en el enlace.

## Fuera de alcance (v1)
- Sincronizar entre varios móviles o usuarios.
- Firma con certificado digital (la firma manuscrita en pantalla es una firma electrónica simple).
- Facturas, logotipo en el PDF, adjuntar fotos o planos al presupuesto.
- Leer automáticamente el total de un PDF adjunto (se indica a mano).

## Legal
- Firma electrónica simple (Reglamento eIDAS 910/2014): válida como aceptación, con su valor probatorio reforzado por el registro de firma y la huella.
- RGPD: los datos del cliente solo se guardan en el móvil de la empresa; el cliente consiente al firmar. El enlace lleva los datos tras «#», que no se envía a ningún servidor.
