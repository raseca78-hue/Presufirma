import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Screen } from '../components/Layout';
import { ErrorBox, TextArea, TextField } from '../components/Fields';
import { PresupuestoView } from '../components/PresupuestoView';
import { PdfSlot } from '../components/PdfSlot';
import { CloudError, downloadPdf } from '../lib/cloud';
import { SignForm } from '../components/SignForm';
import { downloadBlob } from '../lib/browser';
import { formatDay, isExpired, validUntil } from '../lib/dates';
import { sha256Bytes, textHash } from '../lib/hash';
import { formatCents, snapshotTotals } from '../lib/money';
import { cleanFirmante, textoAceptacion } from '../lib/presupuesto';
import { makeReturnLink, readSignLink, RemoteError, waUrl, type SignLinkData } from '../lib/remote';
import type { Firma, Firmante } from '../lib/types';

type State =
  | { step: 'loading' }
  | { step: 'error'; message: string }
  | { step: 'view'; data: SignLinkData }
  | { step: 'signed'; data: SignLinkData; text: string; firma: Firma; huellaTexto: string; pdfBytes: Uint8Array | null }
  | { step: 'rejected'; data: SignLinkData; text: string };

/**
 * Pantalla que abre el cliente con el enlace de WhatsApp: ve el presupuesto, lo firma (o lo rechaza)
 * y devuelve la respuesta a la empresa con otro enlace. No guarda nada en su móvil.
 */
export default function RemoteSign() {
  const [search] = useSearchParams();
  const d = search.get('d') ?? '';
  const [state, setState] = useState<State>({ step: 'loading' });

  useEffect(() => {
    let alive = true;
    readSignLink(d)
      .then((data) => alive && setState({ step: 'view', data }))
      .catch((e) => alive && setState({ step: 'error', message: e instanceof RemoteError ? e.message : 'No se ha podido abrir el enlace.' }));
    return () => {
      alive = false;
    };
  }, [d]);

  if (state.step === 'loading') return <Screen title="Presupuesto"><p className="muted" role="status">Abriendo presupuesto…</p></Screen>;
  if (state.step === 'error') return <Screen title="Presupuesto"><ErrorBox message={state.message} /></Screen>;
  if (state.step === 'signed' || state.step === 'rejected') return <Done state={state} />;
  return <View data={state.data} onDone={(s) => { setState(s); window.scrollTo(0, 0); }} />;
}

/** Descarga y descifra el PDF del enlace, y comprueba que es exactamente el que se envió. */
function useRemotePdf(data: SignLinkData): { bytes: Uint8Array<ArrayBuffer> | null; error: string | null } {
  const [st, setSt] = useState<{ bytes: Uint8Array<ArrayBuffer> | null; error: string | null }>({ bytes: null, error: null });
  useEffect(() => {
    if (!data.remoto || !data.snapshot.pdf) return;
    let alive = true;
    (async () => {
      try {
        const bytes = await downloadPdf(data.remoto!);
        if ((await sha256Bytes(bytes)) !== data.snapshot.pdf!.sha256) throw new CloudError('El PDF recibido no coincide con el presupuesto. Pida que se lo vuelvan a enviar.');
        if (alive) setSt({ bytes, error: null });
      } catch (e) {
        if (alive) setSt({ bytes: null, error: e instanceof CloudError ? e.message : 'No se ha podido abrir el PDF.' });
      }
    })();
    return () => {
      alive = false;
    };
  }, [data]);
  return st;
}

function View({ data, onDone }: { data: SignLinkData; onDone: (s: State) => void }) {
  const s = data.snapshot;
  const remotePdf = useRemotePdf(data);
  const empresa = s.empresa.nombreComercial;
  const total = formatCents(snapshotTotals(s).totalCents);
  const [rejecting, setRejecting] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [rejName, setRejName] = useState(s.cliente.nombre);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (isExpired(s.fecha, s.validezDias)) {
    return (
      <Screen title={`Presupuesto ${s.numero}`}>
        <div className="alert warn">Este presupuesto caducó el {formatDay(validUntil(s.fecha, s.validezDias))} y ya no se puede firmar. Pida a {empresa} que se lo renueve.</div>
        {s.empresa.telefono && <a className="btn primary block" href={waUrl(s.empresa.telefono, `Hola, el presupuesto nº ${s.numero} ha caducado. ¿Me lo podéis renovar?`)} target="_blank" rel="noopener noreferrer">Escribir a {empresa}</a>}
        <PresupuestoView s={s} />
      </Screen>
    );
  }
  const pdfSlot = s.pdf && <PdfSlot bytes={remotePdf.bytes} error={remotePdf.error} paginas={s.pdf.paginas} open />;
  const pdfReady = !s.pdf || !!remotePdf.bytes;

  const sign = async (f: Firmante, png: string, strokes: import('../lib/signature').Point[][]): Promise<string | null> => {
    try {
      const firmante = cleanFirmante(f);
      const signedAt = new Date().toISOString();
      const dispositivo = navigator.userAgent;
      const hash = await textHash(s, firmante);
      const link = await makeReturnLink({ tipo: 'firma', envioId: data.envioId, at: signedAt, hash, firmante, strokes, dispositivo });
      const firma: Firma = { signedAt, firmante, firmaPng: png, remota: true, dispositivo, snapshot: s, consentimiento: true, huella: '' };
      onDone({ step: 'signed', data, firma, huellaTexto: hash, pdfBytes: remotePdf.bytes, text: `He firmado el presupuesto nº ${s.numero}. Abre este enlace para guardarlo:\n\n${link}` });
      return null;
    } catch {
      return 'No se ha podido preparar la firma. Inténtelo de nuevo.';
    }
  };

  const reject = async () => {
    if (busy) return;
    if (!rejName.trim()) return setError('Escriba su nombre.');
    setBusy(true);
    try {
      const firmante = cleanFirmante({ nombre: rejName, dni: '' });
      const at = new Date().toISOString();
      const link = await makeReturnLink({
        tipo: 'rechazo', envioId: data.envioId, at, hash: await textHash(s, firmante), firmante, motivo, dispositivo: navigator.userAgent,
      });
      onDone({ step: 'rejected', data, text: `No acepto el presupuesto nº ${s.numero}.${motivo.trim() ? ` Motivo: ${motivo.trim()}` : ''}\n\n${link}` });
    } catch {
      setError('No se ha podido preparar la respuesta. Inténtelo de nuevo.');
      setBusy(false);
    }
  };

  return (
    <Screen title={`Presupuesto ${s.numero}`}>
      <p className="muted">{empresa} le envía este presupuesto. Revíselo y, si está de acuerdo, fírmelo con el dedo al final de la página.</p>
      <PresupuestoView s={s} pdfSlot={pdfSlot} />
      {pdfReady && <SignForm
        initial={{ nombre: s.cliente.nombre, dni: s.cliente.nif }}
        aceptacion={textoAceptacion(s, total)}
        empresa={empresa}
        submitLabel="Firmar y aceptar"
        onSign={sign}
      />}
      {!rejecting ? (
        <button type="button" className="btn secondary block" onClick={() => setRejecting(true)}>No acepto el presupuesto</button>
      ) : (
        <div className="card">
          <h2>Rechazar el presupuesto</h2>
          <TextField label="Su nombre" value={rejName} onChange={setRejName} />
          <TextArea label="Motivo (opcional)" value={motivo} onChange={setMotivo} />
          <ErrorBox message={error} />
          <button type="button" className="btn danger block" onClick={reject} disabled={busy}>Rechazar y avisar a {empresa}</button>
          <button type="button" className="btn secondary block" onClick={() => setRejecting(false)} disabled={busy}>Volver</button>
        </div>
      )}
    </Screen>
  );
}

function Done({ state }: { state: Extract<State, { step: 'signed' | 'rejected' }> }) {
  const s = state.data.snapshot;
  const empresa = s.empresa.nombreComercial;
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(state.text);
      setCopied(true);
    } catch {
      setError('No se ha podido copiar.');
    }
  };
  const pdf = async () => {
    if (state.step !== 'signed') return;
    try {
      const { buildPdf, pdfFileName } = await import('../lib/pdf');
      const extra = { huellaTexto: state.huellaTexto };
      if (s.pdf && state.pdfBytes) {
        const { buildSignedPdf } = await import('../lib/pdfsign');
        const signed = await buildSignedPdf(state.pdfBytes, s, state.firma, extra);
        downloadBlob(new Blob([signed as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), pdfFileName(s, true));
      } else {
        downloadBlob(buildPdf(s, state.firma, extra).output('blob'), pdfFileName(s, true));
      }
    } catch {
      setError('No se ha podido generar el PDF.');
    }
  };
  const signed = state.step === 'signed';
  return (
    <Screen title={`Presupuesto ${s.numero}`}>
      <div className={`alert ${signed ? 'ok' : 'warn'}`} role="status">{signed ? 'Presupuesto firmado.' : 'Ha rechazado el presupuesto.'}</div>
      <div className="card">
        <strong>Último paso: {signed ? 'envíe la firma' : 'avise'} a {empresa}</strong>
        <p className="small">Se abrirá WhatsApp con el mensaje preparado. Solo tiene que pulsar enviar.</p>
      </div>
      <a className="btn primary block" href={waUrl(s.empresa.telefono, state.text)} target="_blank" rel="noopener noreferrer">
        {signed ? 'Enviar firma por WhatsApp' : 'Enviar respuesta por WhatsApp'}
      </a>
      <button type="button" className="btn secondary block" onClick={copy}>{copied ? 'Mensaje copiado' : 'Copiar mensaje'}</button>
      {signed && <button type="button" className="btn secondary block" onClick={pdf}>Descargar mi copia en PDF</button>}
      <ErrorBox message={error} />
    </Screen>
  );
}
