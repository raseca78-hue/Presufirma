import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';

const SHOTS = 'capturas';
mkdirSync(SHOTS, { recursive: true });

const mobile = {
  baseURL: 'http://localhost:4173', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  deviceScaleFactor: 2, locale: 'es-ES', timezoneId: 'Europe/Madrid', acceptDownloads: true,
};

const consoleErrors: string[] = [];
function watch(p: Page, who: string) {
  p.on('console', (m) => {
    // El 404 del PDF anulado es lo esperado en su prueba (el navegador siempre lo anota en la consola).
    if (/status of 404/.test(m.text())) return;
    if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`${who} ${m.type()}: ${m.text()}`);
  });
  p.on('pageerror', (e) => consoleErrors.push(`${who} pageerror: ${e.message}`));
  p.on('dialog', (d) => d.accept());
}

async function shot(p: Page, name: string) {
  // Nada se sale de la pantalla por los lados.
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `scroll horizontal en ${name}`).toBeLessThanOrEqual(0);
  await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

function pdfShot(pdfPath: string, out: string) {
  try {
    execFileSync('pdftoppm', ['-r', '60', '-png', pdfPath, out]);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
}

async function sign(p: Page) {
  const canvas = p.getByTestId('signature');
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  const x0 = box.x + 30;
  const y0 = box.y + box.height / 2;
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  for (let i = 1; i <= 24; i++) await p.mouse.move(x0 + i * 10, y0 + Math.sin(i / 2) * 30, { steps: 2 });
  await p.mouse.up();
}

/** Saca el enlace de un botón de WhatsApp (wa.me/…?text=…). */
async function linkFromWhatsApp(p: Page, name: RegExp): Promise<{ phone: string; text: string; link: string }> {
  const href = (await p.getByRole('link', { name }).getAttribute('href'))!;
  const u = new URL(href);
  const text = u.searchParams.get('text')!;
  const link = /(http\S+#\/\S+)/.exec(text)![1];
  return { phone: u.pathname.slice(1), text, link: link.replace('http://localhost:4173/', '/') };
}

/** Chrome de escritorio ya abre el menú «Compartir» del sistema y la prueba se quedaría esperando: se fuerza la descarga. */
const noShare = () => Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });

async function newClientPage(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext(mobile);
  await ctx.addInitScript(noShare);
  const page = await ctx.newPage();
  watch(page, '[cliente]');
  return { ctx, page };
}

let ctx: BrowserContext;
let page: Page;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ ...mobile, serviceWorkers: 'allow' });
  await ctx.addInitScript(noShare);
  page = await ctx.newPage();
  watch(page, '[empresa]');
});

test.afterAll(async () => {
  await ctx.close();
  expect(consoleErrors).toEqual([]);
});

async function fillPresupuesto(p: Page, data: { cliente: string; tel?: string; nif?: string; obra: string; partidas: [string, string, string, string][]; iva?: string }) {
  await p.getByLabel('Nombre o empresa').fill(data.cliente);
  if (data.nif) await p.getByLabel('DNI / CIF').fill(data.nif);
  if (data.tel) await p.getByLabel('Teléfono').fill(data.tel);
  await p.getByLabel('Descripción breve').fill(data.obra);
  for (let i = 0; i < data.partidas.length; i++) {
    if (i > 0) await p.getByRole('button', { name: 'Añadir partida' }).click();
    const card = p.getByTestId('partida').nth(i);
    const [c, q, u, pr] = data.partidas[i];
    await card.getByLabel('Concepto').fill(c);
    await card.getByLabel('Cantidad').fill(q);
    await card.getByLabel('Unidad').fill(u);
    await card.getByLabel('Precio (€)').fill(pr);
  }
  if (data.iva) await p.getByLabel('IVA (%)').fill(data.iva);
}

test('primer arranque y datos de la empresa', async () => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'PresuFirma' })).toBeVisible();
  await expect(page.getByText('Primero, tus datos.')).toBeVisible();
  await shot(page, '01-inicio-vacio');

  await page.getByRole('link', { name: 'Ajustes', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar datos' }).click();
  await expect(page.getByText('Indica el nombre de la empresa.')).toBeVisible();
  await page.getByLabel('Nombre comercial').fill('Construcciones Tahivilla');
  await page.getByLabel('Titular o razón social').fill('Rafael Segarra');
  await page.getByLabel('NIF / CIF').fill('12345678A');
  await page.getByLabel('Teléfono (WhatsApp)').fill('600 111 222');
  await page.getByRole('button', { name: 'Guardar datos' }).click();
  await expect(page.getByText('DNI, NIE o CIF no válido')).toBeVisible();
  await page.getByLabel('NIF / CIF').fill('12345678Z');
  await page.getByLabel('Dirección').fill('Calle Tarifa 6');
  await page.getByLabel('Localidad').fill('Tahivilla (Cádiz)');
  await page.getByRole('button', { name: 'Guardar datos' }).click();
  await expect(page.getByText('Datos guardados.')).toBeVisible();
  await sign(page);
  await page.getByRole('button', { name: 'Guardar firma' }).click();
  await expect(page.getByAltText('Firma de la empresa')).toBeVisible();
  await shot(page, '02-ajustes');
});

test('crear un presupuesto: validación, importes y guardado', async () => {
  await page.getByRole('link', { name: 'Inicio', exact: true }).click();
  await expect(page.getByText('Primero, tus datos.')).toHaveCount(0);
  await page.getByRole('link', { name: 'Nuevo presupuesto' }).click();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Indica el nombre del cliente.')).toBeVisible();
  await expect(page.getByText('Describe brevemente la obra')).toBeVisible();
  await expect(page.getByText('Escribe el concepto de la partida.')).toBeVisible();

  await fillPresupuesto(page, {
    cliente: 'Ana Pérez Núñez', tel: '611 222 333', nif: '12345678Z', obra: 'Reforma de baño completo',
    partidas: [
      ['Demolición de alicatado y solado existente, con retirada de escombros a vertedero autorizado', '12,5', 'm²', '18'],
      ['Plato de ducha de resina 140×80 colocado', '1', 'ud', '450'],
      ['Descuento por pronto pago', '1', 'ud', '-50'],
    ],
    iva: '10',
  });
  // 12,5 × 18 = 225 + 450 − 50 = 625 → IVA 62,50 → 687,50
  await expect(page.getByTestId('editor-total')).toHaveText('687,50 €');
  // Cantidad mala
  await page.getByTestId('partida').nth(1).getByLabel('Cantidad').fill('1,2345');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('máximo 3 decimales')).toBeVisible();
  await page.getByTestId('partida').nth(1).getByLabel('Cantidad').fill('1');
  // Reordenar: subir la partida 2
  await page.getByRole('button', { name: 'Subir partida 2' }).click();
  await expect(page.getByTestId('partida').nth(0).getByLabel('Concepto')).toHaveValue(/Plato de ducha/);
  await shot(page, '03-editor');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: /^Nº \d{4}-001$/ })).toBeVisible();
  await expect(page.getByTestId('total')).toHaveText('687,50 €');
  await shot(page, '04-detalle-borrador');
});

test('PDF del presupuesto sin firmar', async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF', exact: true }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^presupuesto-\d{4}-001-ana-perez-nunez\.pdf$/);
  const path = `${SHOTS}/presupuesto.pdf`;
  await dl.saveAs(path);
  pdfShot(path, `${SHOTS}/05-pdf`);
});

test('enviar por WhatsApp, el cliente firma en su móvil y la firma vuelve', async ({ browser }) => {
  await page.getByRole('link', { name: /Enviar para firmar/ }).click();
  await expect(page.getByLabel('Teléfono del cliente')).toHaveValue('611 222 333');
  await page.getByRole('button', { name: 'Preparar envío' }).click();
  const out = await linkFromWhatsApp(page, /Abrir WhatsApp/);
  expect(out.phone).toBe('34611222333');
  expect(out.text).toContain('Hola Ana, te envío el presupuesto');
  expect(out.text).toContain('687,50 €');
  expect(out.link.length).toBeLessThan(4000);
  await shot(page, '06-enviar');
  await page.getByRole('link', { name: 'Volver al presupuesto' }).click();
  await expect(page.getByText('Esperando firma').first()).toBeVisible();

  // Móvil del cliente (otro navegador, sin datos).
  const client = await newClientPage(browser);
  await client.page.goto(out.link);
  await expect(client.page.getByText('Construcciones Tahivilla le envía este presupuesto')).toBeVisible();
  await expect(client.page.getByRole('navigation')).toHaveCount(0);
  await expect(client.page.getByTestId('total')).toHaveText('687,50 €');
  await expect(client.page.getByLabel('DNI / NIE')).toHaveValue('12345678Z');
  await shot(client.page, '07-cliente-ve-presupuesto');
  const signBtn = client.page.getByRole('button', { name: 'Firmar y aceptar' });
  await expect(signBtn).toBeDisabled();
  await sign(client.page);
  await client.page.getByRole('checkbox').check();
  await signBtn.click();
  await expect(client.page.getByText('Presupuesto firmado.')).toBeVisible();
  const back = await linkFromWhatsApp(client.page, /Enviar firma por WhatsApp/);
  expect(back.phone).toBe('34600111222');
  const [dl] = await Promise.all([client.page.waitForEvent('download'), client.page.getByRole('button', { name: 'Descargar mi copia en PDF' }).click()]);
  await dl.saveAs(`${SHOTS}/copia-cliente.pdf`);
  pdfShot(`${SHOTS}/copia-cliente.pdf`, `${SHOTS}/08-pdf-copia-cliente`);
  await shot(client.page, '08-cliente-firmado');
  await client.ctx.close();

  // La empresa abre el enlace de vuelta.
  await page.goto(back.link);
  await expect(page.getByText('¡Presupuesto aceptado!')).toBeVisible();
  await expect(page.getByText('Firmado por Ana Pérez Núñez')).toBeVisible();
  await expect(page.getByText('Comprobado: nada ha cambiado desde la firma.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar', exact: true })).toHaveCount(0);
  await shot(page, '09-empresa-recibe-firma');
  // Abrirlo otra vez no duplica ni falla.
  await page.goto(back.link);
  await expect(page.getByText('Firmado por Ana Pérez Núñez')).toBeVisible();

  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF firmado' }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/-firmado\.pdf$/);
  await pdf.saveAs(`${SHOTS}/firmado.pdf`);
  pdfShot(`${SHOTS}/firmado.pdf`, `${SHOTS}/10-pdf-firmado`);
});

test('firma en persona en el móvil de la empresa', async () => {
  await page.goto('/#/nuevo');
  await fillPresupuesto(page, { cliente: 'Juan Gómez', obra: 'Pintura de fachada', partidas: [['Pintura plástica en fachada, dos manos', '85', 'm²', '9,50']] });
  await expect(page.getByTestId('editor-total')).toHaveText('977,08 €'); // 807,50 + 21 %
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('link', { name: 'Firmar aquí, en persona' }).click();
  await page.getByLabel('DNI / NIE').fill('12345678A');
  await sign(page);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Firmar y aceptar' }).click();
  await expect(page.getByText('DNI o NIE no válido')).toBeVisible();
  await page.getByLabel('DNI / NIE').fill('X1234567L');
  await shot(page, '11-firma-en-persona');
  await page.getByRole('button', { name: 'Firmar y aceptar' }).click();
  await expect(page.getByText('Firmado en persona, en este móvil')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Borrar presupuesto' })).toHaveCount(0);
});

test('el cliente rechaza el presupuesto', async ({ browser }) => {
  await page.goto('/#/nuevo');
  await fillPresupuesto(page, { cliente: 'Luis Martín', tel: '622333444', obra: 'Cambio de ventanas', partidas: [['Ventana de aluminio con rotura de puente térmico', '4', 'ud', '520']] });
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('link', { name: /Enviar para firmar/ }).click();
  await page.getByRole('button', { name: 'Preparar envío' }).click();
  const out = await linkFromWhatsApp(page, /Abrir WhatsApp/);
  const client = await newClientPage(browser);
  await client.page.goto(out.link);
  await client.page.getByRole('button', { name: 'No acepto el presupuesto' }).click();
  await client.page.getByLabel('Motivo (opcional)').fill('Tengo otro más barato');
  await client.page.getByRole('button', { name: /Rechazar y avisar/ }).click();
  await expect(client.page.getByText('Ha rechazado el presupuesto.')).toBeVisible();
  const back = await linkFromWhatsApp(client.page, /Enviar respuesta por WhatsApp/);
  await client.ctx.close();
  await page.goto(back.link);
  await expect(page.getByText('Motivo: «Tengo otro más barato».')).toBeVisible();
  await shot(page, '12-rechazado');
});

test('cambiar un presupuesto enviado anula el enlace', async ({ browser }) => {
  await page.goto('/#/nuevo');
  await fillPresupuesto(page, { cliente: 'Marta Ruiz', obra: 'Solería', partidas: [['Solería porcelánica', '30', 'm²', '35']] });
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('link', { name: /Enviar para firmar/ }).click();
  await page.getByRole('button', { name: 'Preparar envío' }).click();
  const out = await linkFromWhatsApp(page, /Abrir WhatsApp/);
  await page.getByRole('link', { name: 'Volver al presupuesto' }).click();
  await page.getByRole('link', { name: 'Editar', exact: true }).click();
  await expect(page.getByText('Ya enviado al cliente')).toBeVisible();
  await page.getByTestId('partida').nth(0).getByLabel('Precio (€)').fill('32');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Borrador', { exact: true })).toBeVisible();

  const client = await newClientPage(browser);
  await client.page.goto(out.link);
  await sign(client.page);
  await client.page.getByRole('checkbox').check();
  await client.page.getByRole('button', { name: 'Firmar y aceptar' }).click();
  const back = await linkFromWhatsApp(client.page, /Enviar firma por WhatsApp/);
  await client.ctx.close();
  await page.goto(back.link);
  await expect(page.getByText('No encuentro aquí el presupuesto que enviaste')).toBeVisible();
  await shot(page, '13-enlace-antiguo');
});

test('lo escrito no se pierde si sales del editor', async () => {
  await page.goto('/#/nuevo');
  await page.getByLabel('Nombre o empresa').fill('Cliente a medias');
  await page.getByRole('link', { name: 'Presupuestos', exact: true }).click();
  await page.getByRole('link', { name: 'Inicio', exact: true }).click();
  await page.getByRole('link', { name: 'Nuevo presupuesto' }).click();
  await expect(page.getByText('Se ha recuperado lo que estabas escribiendo.')).toBeVisible();
  await expect(page.getByLabel('Nombre o empresa')).toHaveValue('Cliente a medias');
  await page.getByRole('button', { name: 'Descartar cambios' }).click();
  await expect(page.getByLabel('Nombre o empresa')).toHaveValue('');
  // Autocompletar un cliente anterior
  await page.getByLabel('Nombre o empresa').fill('Ana Pérez Núñez');
  await expect(page.getByLabel('Teléfono')).toHaveValue('611 222 333');
  await page.goto('/#/');
});

test('lista, filtros, búsqueda e inicio', async () => {
  await page.goto('/#/presupuestos');
  await expect(page.getByTestId('pres-item')).toHaveCount(4);
  await page.getByRole('button', { name: 'Firmado' }).click();
  await expect(page.getByTestId('pres-item')).toHaveCount(2);
  await page.getByRole('button', { name: 'Todos' }).click();
  await page.getByLabel('Buscar').fill('ventanas');
  await expect(page.getByTestId('pres-item')).toHaveCount(1);
  await page.getByLabel('Buscar').fill('');
  await shot(page, '14-lista');
  await page.getByRole('link', { name: 'Inicio', exact: true }).click();
  await expect(page.getByTestId('mes')).toHaveText('1.664,58 €'); // 687,50 + 977,08
  await shot(page, '15-inicio');
});

test('pegar el enlace de respuesta en Inicio', async () => {
  await page.getByLabel('Enlace del cliente').fill('hola esto no es un enlace');
  await page.getByRole('button', { name: 'Guardar respuesta' }).click();
  await expect(page.getByText('no parece el enlace de respuesta')).toBeVisible();
});

test('enlaces dañados y caducados', async ({ browser }) => {
  const client = await newClientPage(browser);
  await client.page.goto('/#/firmar?d=abcdef');
  await expect(client.page.getByText('El enlace está incompleto o dañado')).toBeVisible();
  // Presupuesto caducado: se fabrica un enlace con fecha antigua usando el propio código de la app.
  await page.goto('/#/nuevo');
  await fillPresupuesto(page, { cliente: 'Pedro Antiguo', obra: 'Obra vieja', partidas: [['Algo', '1', 'ud', '100']] });
  await page.getByLabel('Fecha').fill('2025-01-10');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('La validez terminó')).toBeVisible();
  await page.getByRole('link', { name: /Enviar para firmar/ }).click();
  await page.getByRole('button', { name: 'Preparar envío' }).click();
  const out = await linkFromWhatsApp(page, /Abrir WhatsApp/);
  await client.page.goto(out.link);
  await expect(client.page.getByText(/caducó el 9 de febrero de 2025/)).toBeVisible();
  await expect(client.page.getByRole('button', { name: 'Firmar y aceptar' })).toHaveCount(0);
  await shot(client.page, '16-caducado');
  await client.ctx.close();
});

test('los datos siguen ahí tras recargar y la copia de seguridad se descarga', async () => {
  await page.reload();
  await page.goto('/#/presupuestos');
  await expect(page.getByTestId('pres-item')).toHaveCount(5);
  await page.goto('/#/ajustes');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar copia de seguridad' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^presufirma-copia-\d{4}-\d{2}-\d{2}\.json$/);
});

test('escritorio', async ({ browser }) => {
  const desk = await browser.newContext({ baseURL: 'http://localhost:4173', viewport: { width: 1280, height: 900 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
  const p = await desk.newPage();
  watch(p, '[escritorio]');
  await p.goto('/#/nuevo');
  await shot(p, '17-escritorio-editor');
  await desk.close();
});

test('el error de una partida la sigue al reordenarla y la barra de total no tapa el menú', async () => {
  await page.goto('/#/nuevo');
  if (await page.getByRole('button', { name: 'Descartar cambios' }).count()) await page.getByRole('button', { name: 'Descartar cambios' }).click();
  await page.getByRole('button', { name: 'Añadir partida' }).click();
  await page.getByTestId('partida').nth(0).getByLabel('Concepto').fill('Primera');
  await page.getByTestId('partida').nth(1).getByLabel('Cantidad').fill('x');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByTestId('partida').nth(1).getByText('Cantidad no válida')).toBeVisible();
  await page.getByRole('button', { name: 'Subir partida 2' }).click();
  await expect(page.getByTestId('partida').nth(0).getByText('Cantidad no válida')).toBeVisible();
  await expect(page.getByTestId('partida').nth(1).getByText('Cantidad no válida')).toHaveCount(0);
  await page.getByTestId('partida').nth(0).getByLabel('Cantidad').fill('2');
  await expect(page.getByText('Cantidad no válida')).toHaveCount(0);
  const bar = (await page.locator('.sticky-total').boundingBox())!;
  const nav = (await page.getByRole('navigation').boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual(nav.y);
  await page.screenshot({ path: `${SHOTS}/18-editor-pantalla.png` });
});

test('presupuesto en PDF: adjuntar, enviar cifrado, el cliente lo ve entero y firma', async ({ browser }) => {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const src = await PDFDocument.create();
  const font = await src.embedFont(StandardFonts.HelveticaBold);
  for (const t of ['PRESUPUESTO 77 - Reforma de cocina', 'Pagina 2 - Total 12.500,00 EUR']) src.addPage([595, 842]).drawText(t, { x: 60, y: 760, size: 22, font });
  const pdfBytes = Buffer.from(await src.save());

  await page.goto('/#/nuevo');
  if (await page.getByRole('button', { name: 'Descartar cambios' }).count()) await page.getByRole('button', { name: 'Descartar cambios' }).click();
  await page.getByLabel('Nombre o empresa').fill('Carmen Vidal');
  await page.getByLabel('Teléfono').fill('633444555');
  await page.getByLabel('Descripción breve').fill('Reforma de cocina');
  await page.getByRole('button', { name: 'Adjuntar PDF' }).click();
  // Un archivo que no es PDF se rechaza.
  await page.getByLabel('Archivo PDF del presupuesto').setInputFiles({ name: 'foto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('no soy un pdf') });
  await expect(page.getByText('El archivo no es un PDF.')).toBeVisible();
  await page.getByLabel('Archivo PDF del presupuesto').setInputFiles({ name: 'Presupuesto cocina.pdf', mimeType: 'application/pdf', buffer: pdfBytes });
  await expect(page.getByTestId('pdf-adjunto')).toContainText('2 páginas');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Indica el importe total del PDF (con IVA).')).toBeVisible();
  await page.getByLabel(/Importe total del PDF/).fill('12.500');
  await expect(page.getByTestId('editor-total')).toHaveText('12.500,00 €');
  await shot(page, '19-editor-pdf');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByTestId('total')).toHaveText('12.500,00 €');
  await page.getByRole('button', { name: /Ver el PDF \(2 páginas\)/ }).click();
  await expect(page.getByTestId('pdf-page')).toHaveCount(2);
  await shot(page, '20-detalle-pdf');

  await page.getByRole('link', { name: /Enviar para firmar/ }).click();
  await page.getByRole('button', { name: 'Preparar envío' }).click();
  const out = await linkFromWhatsApp(page, /Abrir WhatsApp/);
  expect(out.link.length).toBeLessThan(3000);

  const client = await newClientPage(browser);
  await client.page.goto(out.link);
  await expect(client.page.getByTestId('pdf-page')).toHaveCount(2);
  await expect(client.page.getByTestId('total')).toHaveText('12.500,00 €');
  await expect(client.page.getByText(/contenido en el documento «Presupuesto cocina.pdf» \(2 páginas\)/)).toBeVisible();
  await shot(client.page, '21-cliente-ve-pdf');
  await sign(client.page);
  await client.page.getByRole('checkbox').check();
  await client.page.getByRole('button', { name: 'Firmar y aceptar' }).click();
  const [copy] = await Promise.all([client.page.waitForEvent('download'), client.page.getByRole('button', { name: 'Descargar mi copia en PDF' }).click()]);
  await copy.saveAs(`${SHOTS}/pdf-copia-cliente.pdf`);
  const back = await linkFromWhatsApp(client.page, /Enviar firma por WhatsApp/);
  await client.ctx.close();

  await page.goto(back.link);
  await expect(page.getByText('¡Presupuesto aceptado!')).toBeVisible();
  await expect(page.getByText('Comprobado: nada ha cambiado desde la firma.')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF firmado' }).click()]);
  const path = `${SHOTS}/pdf-firmado.pdf`;
  await dl.saveAs(path);
  const signed = await PDFDocument.load(readFileSync(path));
  expect(signed.getPageCount()).toBe(3); // 2 originales + hoja de firma
  pdfShot(path, `${SHOTS}/22-pdf-adjunto-firmado`);
  const clientCopy = await PDFDocument.load(readFileSync(`${SHOTS}/pdf-copia-cliente.pdf`));
  expect(clientCopy.getPageCount()).toBe(3);
});

test('atajo: enviar un PDF para firmar desde Inicio, con el total leído del PDF', async ({ browser }) => {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const src = await PDFDocument.create();
  const font = await src.embedFont(StandardFonts.Helvetica);
  const pg = src.addPage([595, 842]);
  const rows: [string, string][] = [['Base imponible', '2.500,00 EUR'], ['IVA 21,00 %', '525,00 EUR'], ['TOTAL PRESUPUESTO', '3.025,00 EUR']];
  rows.forEach(([a, b], i) => {
    pg.drawText(a, { x: 60, y: 700 - i * 30, size: 14, font });
    pg.drawText(b, { x: 400, y: 700 - i * 30, size: 14, font });
  });
  const pdfBytes = Buffer.from(await src.save());

  await page.goto('/#/');
  await page.getByLabel('PDF para enviar a firmar').setInputFiles({ name: 'Reforma_bano-Luis.pdf', mimeType: 'application/pdf', buffer: pdfBytes });
  await expect(page.getByRole('heading', { name: 'Enviar PDF para firmar' })).toBeVisible();
  await expect(page.getByTestId('pdf-adjunto')).toContainText('1 página');
  await expect(page.getByLabel(/Total del presupuesto/)).toHaveValue('3.025,00');
  await expect(page.getByText('Leído del PDF: compruébalo.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Obra')).toHaveValue('Reforma bano Luis');
  await page.getByRole('button', { name: 'Enviar por WhatsApp para firmar' }).click();
  await expect(page.getByText('Indica el nombre del cliente.')).toBeVisible();
  await page.getByLabel('Cliente', { exact: true }).fill('Luis Gómez');
  await page.getByLabel('WhatsApp del cliente').fill('611222333');
  await shot(page, '23-atajo-pdf');
  await page.getByRole('button', { name: 'Enviar por WhatsApp para firmar' }).click();
  const out = await linkFromWhatsApp(page, /Abrir WhatsApp/);
  expect(out.phone).toBe('34611222333');
  expect(out.text).toContain('«Reforma bano Luis» (total 3.025,00 €)');

  const client = await newClientPage(browser);
  await client.page.goto(out.link);
  await expect(client.page.getByTestId('pdf-page')).toHaveCount(1);
  await expect(client.page.getByTestId('total')).toHaveText('3.025,00 €');
  await sign(client.page);
  await client.page.getByRole('checkbox').check();
  await client.page.getByRole('button', { name: 'Firmar y aceptar' }).click();
  const back = await linkFromWhatsApp(client.page, /Enviar firma por WhatsApp/);
  await client.ctx.close();
  await page.goto(back.link);
  await expect(page.getByText('¡Presupuesto aceptado!')).toBeVisible();
});

test('un enlace de PDF cuyo archivo ya no está en el servidor avisa al cliente', async ({ browser }) => {
  await page.goto('/#/presupuestos');
  await page.getByTestId('pres-item').filter({ hasText: 'Carmen Vidal' }).click();
  await page.getByRole('button', { name: 'Duplicar' }).click();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('link', { name: /Enviar para firmar/ }).click();
  await page.getByRole('button', { name: 'Preparar envío' }).click();
  const out = await linkFromWhatsApp(page, /Abrir WhatsApp/);
  await page.getByRole('link', { name: 'Volver al presupuesto' }).click();
  await page.getByRole('button', { name: 'Anular envío' }).click();
  await expect(page.getByText('Borrador', { exact: true })).toBeVisible();
  const client = await newClientPage(browser);
  // La app borra el PDF del servidor al anular (sin esperar): se reintenta hasta verlo borrado.
  await expect(async () => {
    await client.page.goto('about:blank');
    await client.page.goto(out.link);
    await expect(client.page.getByText('El PDF ya no está en el servidor')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await expect(client.page.getByRole('button', { name: 'Firmar y aceptar' })).toHaveCount(0);
  await client.ctx.close();
});
