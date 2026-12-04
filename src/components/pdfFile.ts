import { db } from '../db/db';
import { addArchivo, RepoError } from '../db/repo';
import { MAX_PDF_BYTES } from '../lib/presupuesto';
import { inspectPdf, PdfError } from '../lib/pdfdoc';
import type { PdfAdjunto } from '../lib/types';

/** Comprueba el PDF elegido y lo guarda en el móvil. Los errores traen un mensaje para la pantalla. */
export async function importPdfFile(file: File): Promise<PdfAdjunto> {
  try {
    if (file.size > MAX_PDF_BYTES) throw new PdfError('El PDF pesa más de 15 MB. Reduce su tamaño y vuelve a intentarlo.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { paginas } = await inspectPdf(bytes);
    return await addArchivo(db, bytes, file.name, paginas);
  } catch (e) {
    throw new PdfError(e instanceof PdfError || e instanceof RepoError ? e.message : 'No se ha podido adjuntar el PDF.');
  }
}

/** «Presupuesto_reforma-baño.pdf» → «Presupuesto reforma baño». */
export function tituloDesdeArchivo(nombre: string): string {
  return nombre.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}
