import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db/db';
import { getSettings } from '../db/repo';
import { ErrorBox } from '../components/Fields';
import { Loading } from '../components/Layout';
import { PresItem } from '../components/PresItem';
import { importPdfFile } from '../components/pdfFile';
import { IconDoc, IconLogo, IconPlus } from '../components/icons';
import { todayMadrid } from '../lib/dates';
import { formatCents } from '../lib/money';
import { empresaReady } from '../lib/presupuesto';
import { extractLinkData } from '../lib/remote';
import { totalOf } from '../lib/view';

export default function Home() {
  const data = useLiveQuery(async () => ({
    settings: await getSettings(db),
    all: await db.presupuestos.orderBy('updatedAt').reverse().toArray(),
  }));
  const navigate = useNavigate();
  const [paste, setPaste] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // «Enviar PDF para firmar»: se elige el archivo aquí mismo y se pasa al atajo con él ya adjunto.
  const pickPdf = async (file: File | undefined) => {
    if (!file) return;
    setPdfBusy(true);
    setPdfError(null);
    try {
      const pdf = await importPdfFile(file);
      navigate('/enviar-pdf', { state: { pdf } });
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : 'No se ha podido adjuntar el PDF.');
      setPdfBusy(false);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const receive = () => {
    const link = extractLinkData(paste);
    if (!link || link.route !== 'recibir') {
      setPasteError('Eso no parece el enlace de respuesta de un cliente. Copia el mensaje entero que te ha llegado por WhatsApp.');
      return;
    }
    navigate(`/recibir?d=${link.d}`);
  };

  if (!data) return <main className="main"><Loading /></main>;
  const { settings, all } = data;
  const month = todayMadrid().slice(0, 7);
  const signedThisMonth = all.filter((p) => p.estado === 'firmado' && p.firma && todayMadrid(new Date(p.firma.signedAt)).slice(0, 7) === month);
  const waiting = all.filter((p) => p.estado === 'enviado');
  const drafts = all.filter((p) => p.estado === 'borrador').length;

  return (
    <>
      <header className="topbar">
        <div className="brand"><IconLogo /><h1>PresuFirma</h1></div>
      </header>
      <main className="main">
        {!empresaReady(settings) && (
          <Link to="/ajustes" className="card-link">
            <div className="alert warn"><strong>Primero, tus datos.</strong> Pon el nombre y el teléfono de tu empresa en Ajustes: salen en el presupuesto y al teléfono te llegarán las firmas.</div>
          </Link>
        )}
        <div className="hero">
          <span className="lbl">Aceptado este mes ({signedThisMonth.length})</span>
          <span className="amt" data-testid="mes">{formatCents(signedThisMonth.reduce((s, p) => s + totalOf(p), 0))}</span>
        </div>
        <div className="stats">
          <Link to="/presupuestos?estado=enviado" className="stat"><strong>{waiting.length}</strong><span className="muted">Esperando firma</span></Link>
          <Link to="/presupuestos?estado=borrador" className="stat"><strong>{drafts}</strong><span className="muted">Borradores</span></Link>
        </div>
        <button type="button" className="btn primary block" onClick={() => fileRef.current?.click()} disabled={pdfBusy}>
          <IconDoc />{pdfBusy ? 'Leyendo el PDF…' : 'Enviar PDF para firmar'}
        </button>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="visually-hidden" aria-label="PDF para enviar a firmar" onChange={(e) => pickPdf(e.target.files?.[0])} />
        <ErrorBox message={pdfError} />
        <Link to="/nuevo" className="btn secondary block"><IconPlus />Nuevo presupuesto con partidas</Link>

        {waiting.length > 0 && (
          <>
            <h2 className="section-title">Esperando firma</h2>
            <div className="list">{waiting.map((p) => <PresItem key={p.id} p={p} />)}</div>
          </>
        )}

        <h2 className="section-title">Recibir firma</h2>
        <div className="card">
          <p className="small muted">Si al abrir el enlace del cliente se abrió el navegador en vez de la app, copia el mensaje y pégalo aquí.</p>
          <div className="field">
            <label htmlFor="paste">Enlace del cliente</label>
            <textarea id="paste" rows={2} value={paste} onChange={(e) => { setPaste(e.target.value); setPasteError(null); }} />
          </div>
          <ErrorBox message={pasteError} />
          <button type="button" className="btn secondary block" onClick={receive} disabled={!paste.trim()}>Guardar respuesta</button>
        </div>

        <h2 className="section-title">Últimos presupuestos</h2>
        {all.length === 0 ? (
          <div className="empty"><p>Aún no tienes presupuestos.</p></div>
        ) : (
          <div className="list">
            {all.slice(0, 5).map((p) => <PresItem key={p.id} p={p} />)}
            {all.length > 5 && <Link to="/presupuestos" className="btn secondary block">Ver todos ({all.length})</Link>}
          </div>
        )}
      </main>
    </>
  );
}
