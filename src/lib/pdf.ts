import { jsPDF } from 'jspdf';
import { formatDateTime, formatDayShort, validUntil } from './dates';
import { formatHash } from './hash';
import { computeTotals, formatCents, formatPct, formatQty, lineTotalCents, snapshotTotals } from './money';
import { textoAceptacion } from './presupuesto';
import type { Firma, Snapshot } from './types';

const M = 16;
const PAGE_W = 210;
const PAGE_H = 297;
const W = PAGE_W - M * 2;
const FOOTER_Y = PAGE_H - 10;
/** Las fuentes básicas del PDF no dibujan algunos símbolos: m² → m2, comillas tipográficas → normales… */
export function pdfSafe(t: string): string {
  return t.replace(/²/g, '2').replace(/³/g, '3').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, '...')
    .replace(/[\u2013\u2014\u2212]/g, '-').replace(/[\u00a0\u202f]/g, ' ');
}

const ACCENT: [number, number, number] = [176, 74, 28];

/**
 * PDF del presupuesto. Sin `firma`: listo para enviar o imprimir, con huecos para firmar a mano.
 * Con `firma`: el presupuesto aceptado, con las firmas y el registro de firma.
 */
export function buildPdf(s: Snapshot, firma?: Firma, extra: { huellaTexto?: string } = {}): jsPDF {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  pdf.setProperties({ title: `Presupuesto ${s.numero}`, author: s.empresa.nombreComercial, creator: 'PresuFirma' });
  let y = M;
  const ensure = (h: number) => {
    if (y + h > FOOTER_Y - 6) {
      pdf.addPage();
      y = M;
      return true;
    }
    return false;
  };
  const text = (t: string, x: number, yy: number, o?: { align?: 'right' | 'center' }) => pdf.text(pdfSafe(t), x, yy, o);

  // ---------- cabecera ----------
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.setTextColor(20);
  const nameLines: string[] = pdf.splitTextToSize(s.empresa.nombreComercial, W * 0.58);
  for (const l of nameLines) {
    text(l, M, y + 4);
    y += 6.5;
  }
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.8);
  pdf.setTextColor(85);
  const e = s.empresa;
  for (const l of [
    [e.titular !== e.nombreComercial ? e.titular : '', e.nif && `NIF ${e.nif}`].filter(Boolean).join(' · '),
    [e.direccion, e.localidad].filter(Boolean).join(', '),
    [e.telefono, e.email].filter(Boolean).join(' · '),
  ].filter(Boolean)) {
    text(l, M, y + 2);
    y += 4.3;
  }
  // Recuadro con número y fechas
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.setTextColor(...ACCENT);
  text(s.pdf ? 'ACEPTACIÓN' : 'PRESUPUESTO', PAGE_W - M, M + 5, { align: 'right' });
  pdf.setFontSize(9.5);
  pdf.setTextColor(30);
  text(`Nº ${s.numero}`, PAGE_W - M, M + 11, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  text(`Fecha: ${formatDayShort(s.fecha)}`, PAGE_W - M, M + 15.5, { align: 'right' });
  text(`Válido hasta: ${formatDayShort(validUntil(s.fecha, s.validezDias))}`, PAGE_W - M, M + 20, { align: 'right' });
  y = Math.max(y, M + 22) + 4;
  pdf.setDrawColor(...ACCENT);
  pdf.setLineWidth(0.6);
  pdf.line(M, y, PAGE_W - M, y);
  pdf.setLineWidth(0.2);
  y += 7;

  // ---------- cliente y obra ----------
  const colW = W / 2 - 4;
  const block = (x: number, title: string, lines: string[]) => {
    let yy = y;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...ACCENT);
    text(title.toUpperCase(), x, yy);
    yy += 5;
    pdf.setTextColor(25);
    pdf.setFontSize(10);
    lines.forEach((l, i) => {
      pdf.setFont('helvetica', i === 0 ? 'bold' : 'normal');
      if (i === 1) pdf.setFontSize(9);
      for (const sl of pdf.splitTextToSize(l, colW) as string[]) {
        text(sl, x, yy);
        yy += i === 0 ? 5 : 4.3;
      }
    });
    return yy;
  };
  const c = s.cliente;
  const yA = block(M, 'Cliente', [c.nombre, ...[c.nif && `NIF ${c.nif}`, c.direccion, [c.telefono, c.email].filter(Boolean).join(' · ')].filter(Boolean)]);
  const yB = block(M + W / 2 + 4, 'Obra', [s.obra.titulo, ...(s.obra.direccion ? [s.obra.direccion] : [])]);
  y = Math.max(yA, yB) + 5;

  if (s.pdf) {
    // Presupuesto en PDF adjunto: esta hoja identifica el documento aceptado (va detrás de sus páginas).
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...ACCENT);
    text('DOCUMENTO DEL PRESUPUESTO', M, y);
    y += 5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(30);
    for (const l of [
      `Archivo: ${s.pdf.nombre}`,
      `Páginas: ${s.pdf.paginas} (las anteriores a esta hoja)`,
      `Huella SHA-256 del documento: ${formatHash(s.pdf.sha256)}`,
    ]) {
      for (const sl of pdf.splitTextToSize(pdfSafe(l), W) as string[]) {
        text(sl, M, y);
        y += 4.6;
      }
    }
    y += 3;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    text('TOTAL (IVA incluido)', PAGE_W - M - 70, y);
    text(formatCents(s.pdf.totalCents), PAGE_W - M - 1, y, { align: 'right' });
    y += 9;
    if (s.condiciones) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(...ACCENT);
      text('OBSERVACIONES', M, y);
      y += 5;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.setTextColor(45);
      for (const para of s.condiciones.split('\n')) {
        for (const l of pdf.splitTextToSize(pdfSafe(para) || ' ', W) as string[]) {
          ensure(4.3);
          text(l, M, y);
          y += 4.3;
        }
      }
      y += 4;
    }
  } else {
    // ---------- partidas ----------
    const cols = { n: M, concepto: M + 8, cant: M + 116, ud: M + 118.5, precio: M + 153, importe: PAGE_W - M };
    const conceptW = 90;
    const head = () => {
      pdf.setFillColor(243, 238, 233);
      pdf.rect(M, y - 4.5, W, 7, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(60);
      text('Nº', cols.n + 1, y);
      text('Concepto', cols.concepto, y);
      text('Cant.', cols.cant, y, { align: 'right' });
      text('Ud.', cols.ud, y);
      text('Precio', cols.precio, y, { align: 'right' });
      text('Importe', cols.importe - 1, y, { align: 'right' });
      y += 6;
    };
    head();
    pdf.setFontSize(9.3);
    s.partidas.forEach((p, i) => {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.3);
      const lines: string[] = pdf.splitTextToSize(pdfSafe(p.concepto), conceptW);
      const h = lines.length * 4.4 + 2.2;
      if (ensure(Math.min(h, 40))) head();
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9.3);
      pdf.setTextColor(25);
      text(String(i + 1), cols.n + 1, y);
      text(formatQty(p.cantidadMilli), cols.cant, y, { align: 'right' });
      text(p.unidad, cols.ud, y);
      text(formatCents(p.precioCents), cols.precio, y, { align: 'right' });
      pdf.setFont('helvetica', 'bold');
      text(formatCents(lineTotalCents(p.cantidadMilli, p.precioCents)), cols.importe - 1, y, { align: 'right' });
      pdf.setFont('helvetica', 'normal');
      lines.forEach((l, j) => {
        if (j > 0 && ensure(4.4)) head();
        text(l, cols.concepto, y);
        y += 4.4;
      });
      y += 1.2;
      pdf.setDrawColor(225);
      pdf.line(M, y - 2.6, PAGE_W - M, y - 2.6);
      y += 1;
    });

    // ---------- totales ----------
    const t = computeTotals(s.partidas, s.ivaPct);
      ensure(26);
    y += 2;
    const tx = PAGE_W - M - 70;
    const row = (label: string, value: string, bold = false) => {
      pdf.setFont('helvetica', bold ? 'bold' : 'normal');
      pdf.setFontSize(bold ? 12 : 9.8);
      pdf.setTextColor(bold ? 15 : 50);
      text(label, tx, y);
      text(value, PAGE_W - M - 1, y, { align: 'right' });
      y += bold ? 7 : 5.2;
    };
    row('Base imponible', formatCents(t.baseCents));
    row(s.ivaPct === 0 ? 'IVA' : `IVA (${formatPct(s.ivaPct)})`, formatCents(t.ivaCents));
    pdf.setDrawColor(...ACCENT);
    pdf.line(tx, y - 2.8, PAGE_W - M, y - 2.8);
    y += 2;
    row('TOTAL', formatCents(t.totalCents), true);
    y += 3;

    // ---------- condiciones ----------
    if (s.condiciones) {
      ensure(14);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(...ACCENT);
      text('CONDICIONES', M, y);
      y += 5;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.setTextColor(45);
      for (const para of s.condiciones.split('\n')) {
        for (const l of pdf.splitTextToSize(para || ' ', W) as string[]) {
          ensure(4.3);
          text(l, M, y);
          y += 4.3;
        }
      }
      y += 4;
    }

  }

  // ---------- firmas ----------
  const sigW = 62;
  const imgH = (png: string) => {
    const pr = pdf.getImageProperties(png);
    return Math.min(28, (pr.height / pr.width) * sigW);
  };
  const hCli = firma ? imgH(firma.firmaPng) : 0;
  const hEmp = firma?.firmaEmpresaPng ? imgH(firma.firmaEmpresaPng) : 0;
  const boxH = Math.max(hCli, hEmp, 24);
  const aceptacion = textoAceptacion(s, formatCents(snapshotTotals(s).totalCents));
  pdf.setFontSize(9);
  const acLines: string[] = pdf.splitTextToSize(pdfSafe(aceptacion), W);
  ensure(boxH + 30 + acLines.length * 4.3);
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(25);
  for (const l of acLines) {
    text(l, M, y);
    y += 4.3;
  }
  y += 4;
  const sigBlock = (x: number, title: string, png: string | undefined, h: number, lines: string[]) => {
    let yy = y;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...ACCENT);
    text(title.toUpperCase(), x, yy);
    yy += 2.5;
    if (png) pdf.addImage(png, 'PNG', x, yy + (boxH - h), sigW, h);
    yy += boxH + 1.5;
    pdf.setDrawColor(140);
    pdf.line(x, yy, x + sigW + 10, yy);
    yy += 4.5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.8);
    pdf.setTextColor(40);
    for (const l of lines) {
      text(l, x, yy);
      yy += 4.2;
    }
    return yy;
  };
  const yL = sigBlock(M, 'Conforme, el cliente', firma?.firmaPng, hCli,
    firma ? [firma.firmante.nombre, firma.firmante.dni, `Fecha: ${formatDayShort(firma.signedAt.slice(0, 10))}`].filter(Boolean) : ['Nombre y DNI:', 'Fecha:']);
  const yR = sigBlock(M + W / 2 + 4, `Por ${e.nombreComercial}`.slice(0, 60), firma?.firmaEmpresaPng, hEmp, [e.titular || e.nombreComercial].filter(Boolean));
  y = Math.max(yL, yR) + 4;

  // ---------- registro de firma ----------
  if (firma) {
    const reg = [
      firma.remota
        ? `Aceptado y firmado el ${formatDateTime(firma.signedAt)} (hora de Madrid) a distancia, en el dispositivo del cliente, mediante un enlace enviado por la empresa.`
        : `Aceptado y firmado el ${formatDateTime(firma.signedAt)} (hora de Madrid) en persona, en el dispositivo de la empresa.`,
      ...(firma.remota && firma.enviadoAt
        ? [`Enlace para firmar enviado el ${formatDateTime(firma.enviadoAt)}${firma.enviadoA ? ` al teléfono ${firma.enviadoA}` : ''}.`]
        : []),
      'El firmante ha leído el presupuesto, lo ha aceptado y ha consentido el tratamiento de sus datos.',
      ...(firma.dispositivo ? [`Dispositivo: ${firma.dispositivo}`] : []),
      ...(extra.huellaTexto ? [`Huella SHA-256 del presupuesto aceptado: ${formatHash(extra.huellaTexto)}`] : []),
      ...(firma.huella ? [`Huella SHA-256 del registro de firma: ${formatHash(firma.huella)}`] : []),
    ];
    pdf.setFontSize(7.8);
    const lines = reg.flatMap((r) => pdf.splitTextToSize(r, W - 8) as string[]);
    const h = lines.length * 3.7 + 9;
    ensure(h);
    pdf.setDrawColor(215);
    pdf.setFillColor(248, 246, 243);
    pdf.roundedRect(M, y, W, h, 2, 2, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(40);
    text('Registro de firma electrónica', M + 4, y + 5);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(80);
    let ry = y + 9;
    for (const l of lines) {
      text(l, M + 4, ry);
      ry += 3.7;
    }
  }

  // ---------- pie ----------
  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.8);
    pdf.setTextColor(120);
    text(`Presupuesto ${s.numero} · ${e.nombreComercial}`, M, FOOTER_Y);
    text(s.pdf ? `Hoja de firma${pages > 1 ? ` ${i}/${pages}` : ''}` : `Página ${i} de ${pages}`, PAGE_W - M, FOOTER_Y, { align: 'right' });
  }
  return pdf;
}

export function pdfFileName(s: Snapshot, firmado: boolean): string {
  const base = `presupuesto-${s.numero}-${s.cliente.nombre}`
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  return `${base}${firmado ? '-firmado' : ''}.pdf`;
}
