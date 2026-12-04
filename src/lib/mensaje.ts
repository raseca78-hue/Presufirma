import { formatCents, snapshotTotals } from './money';
import type { Snapshot } from './types';

/** Mensaje de WhatsApp con el enlace para que el cliente vea y firme el presupuesto. */
export function mensajeEnvio(s: Snapshot, link: string): string {
  const nombre = s.cliente.nombre.trim().split(/\s+/)[0];
  const total = formatCents(snapshotTotals(s).totalCents);
  return (
    `Hola ${nombre}, te envío el presupuesto nº ${s.numero} de «${s.obra.titulo}» (total ${total}). ` +
    `Puedes verlo y firmarlo desde el móvil en este enlace:\n\n${link}\n\n` +
    `Cuando firmes, pulsa «Enviar firma» para que me llegue.\n\n${s.empresa.nombreComercial}`
  );
}
