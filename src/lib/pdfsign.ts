/**
 * PDF firmado de un presupuesto adjunto: las páginas originales SIN CAMBIOS en su contenido,
 * un pie en cada una que remite a la hoja de firma, y al final la hoja de aceptación con las firmas.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { buildPdf, pdfSafe } from './pdf';
import type { Firma, Snapshot } from './types';

export async function buildSignedPdf(original: Uint8Array, s: Snapshot, firma: Firma, extra: { huellaTexto?: string } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const total = doc.getPageCount();
  const note = pdfSafe(`Presupuesto nº ${s.numero} · aceptado y firmado electrónicamente por ${firma.firmante.nombre} · ver hoja de firma (pág. ${total + 1})`);
  doc.getPages().forEach((page) => {
    const { width } = page.getSize();
    const size = 6.5;
    const w = font.widthOfTextAtSize(note, size);
    const x = Math.max(8, (width - w) / 2);
    page.drawRectangle({ x: x - 3, y: 3, width: Math.min(w + 6, width - 10), height: size + 4, color: rgb(1, 1, 1), opacity: 0.85 });
    page.drawText(note, { x, y: 5, size, font, color: rgb(0.45, 0.2, 0.08), maxWidth: width - 16 });
  });
  const sheet = await PDFDocument.load(buildPdf(s, firma, extra).output('arraybuffer'));
  const pages = await doc.copyPages(sheet, sheet.getPageIndices());
  pages.forEach((p) => doc.addPage(p));
  doc.setTitle(`Presupuesto ${s.numero} firmado`);
  doc.setCreator('PresuFirma');
  return doc.save();
}
