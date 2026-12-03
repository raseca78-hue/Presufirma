import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db } from '../db/db';
import { cancelEnvio, deletePresupuesto, duplicatePresupuesto, getSettings, RepoError, updateNotaPrivada } from '../db/repo';
import { ErrorBox } from '../components/Fields';
import { Loading, NotFound, Screen } from '../components/Layout';
import { PresupuestoView } from '../components/PresupuestoView';
import { PdfSlot } from '../components/PdfSlot';
import { useArchivo } from '../components/useArchivo';
import { StatusBadge } from '../components/StatusBadge';
import { shareOrDownload } from '../lib/browser';
import { formatDateTime, isExpired, formatDay, validUntil } from '../lib/dates';
import { formatHash, textHash, verifyFirma } from '../lib/hash';
import { currentSnapshot } from '../lib/view';
import type { Presupuesto } from '../lib/types';

export default function Detail() {
  const { id = '' } = useParams();
  const data = useLiveQuery(async () => ({ p: (await db.presupuestos.get(id)) ?? null, settings: await getSettings(db) }), [id]);
  if (!data) return <Screen title="Presupuesto" back="/presupuestos"><Loading /></Screen>;
  if (!data.p) return <NotFound what="Este presupuesto" back="/presupuestos" />;
  return <DetailInner p={data.p} snapshot={currentSnapshot(data.p, data.settings)} />;
}

function DetailInner({ p, snapshot }: { p: Presupuesto; snapshot: ReturnType<typeof currentSnapshot> }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [integrity, setIntegrity] = useState<boolean | null>(null);
  const [nota, setNota] = useState(p.notaPrivada);
  const [notaSaved, setNotaSaved] = useState(false);
  const respuesta = params.get('respuesta');
  const archivo = useArchivo(p.pdf);

  useEffect(() => {
    if (p.firma) verifyFirma(p.firma).then(setIntegrity).catch(() => setIntegrity(false));
  }, [p.firma]);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof RepoError ? e.message : 'No se ha podido completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  const pdf = () => run(async () => {
    const { buildPdf, pdfFileName } = await import('../lib/pdf');
    const extra = p.firma ? { huellaTexto: await textHash(p.firma.snapshot, p.firma.firmante) } : {};
    const title = `Presupuesto ${snapshot.numero}`;
    if (p.pdf) {
      if (!archivo.bytes) throw new RepoError(archivo.error ?? 'El PDF aún se está cargando.');
      if (!p.firma) return void (await shareOrDownload(new Blob([archivo.bytes], { type: 'application/pdf' }), p.pdf.nombre, title));
      const { buildSignedPdf } = await import('../lib/pdfsign');
      const signed = await buildSignedPdf(archivo.bytes, snapshot, p.firma, extra);
      await shareOrDownload(new Blob([signed as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), pdfFileName(snapshot, true), title);
      return;
    }
    await shareOrDownload(buildPdf(snapshot, p.firma, extra).output('blob'), pdfFileName(snapshot, !!p.firma), title);
  });
  const duplicate = () => run(async () => navigate(`/p/${await duplicatePresupuesto(db, p.id)}/editar`));
  const remove = () => {
    if (!window.confirm(`¿Borrar el presupuesto ${p.numero}? No se puede deshacer.`)) return;
    run(async () => {
      await deletePresupuesto(db, p.id);
      navigate('/presupuestos', { replace: true });
    });
  };
  const cancel = () => {
    if (!window.confirm('Si anulas el envío, el enlace que tiene el cliente dejará de valer y su firma no se guardará. ¿Anular?')) return;
    run(() => cancelEnvio(db, p.id));
  };
  const saveNota = () => run(async () => {
    await updateNotaPrivada(db, p.id, nota);
    setNotaSaved(true);
  });

  const expired = !p.firma && isExpired(snapshot.fecha, snapshot.validezDias);

  return (
    <Screen title={`Nº ${p.numero}`} back="/presupuestos">
      <div className="row"><StatusBadge estado={p.estado} /><span className="muted small">{p.cliente.nombre}</span></div>

      {respuesta === 'firma' && p.firma && <div className="alert ok" role="status"><strong>¡Presupuesto aceptado!</strong> La firma del cliente se ha comprobado y guardado.</div>}
      {respuesta === 'rechazo' && p.rechazo && <div className="alert warn" role="status">El cliente ha rechazado el presupuesto.</div>}

      {p.estado === 'enviado' && p.envio && (
        <div className="alert warn">
          Enviado el {formatDateTime(p.envio.at)}{p.envio.telefono ? ` al ${p.envio.telefono}` : ''}. Cuando el cliente firme, te llegará un enlace por WhatsApp: ábrelo y se guardará aquí.
        </div>
      )}
      {p.estado === 'rechazado' && p.rechazo && (
        <div className="alert error">
          Rechazado el {formatDateTime(p.rechazo.at)}.{p.rechazo.motivo ? <> Motivo: «{p.rechazo.motivo}».</> : ' No ha indicado motivo.'} Puedes editarlo y volver a enviarlo.
        </div>
      )}
      {expired && <div className="alert warn">La validez terminó el {formatDay(validUntil(snapshot.fecha, snapshot.validezDias))}. Si lo envías, cambia antes la fecha o los días de validez.</div>}

      {p.firma && (
        <div className="card">
          <h2>Firmado por {p.firma.firmante.nombre}</h2>
          <img className="sig-img" src={p.firma.firmaPng} alt={`Firma de ${p.firma.firmante.nombre}`} />
          <div className="registro">
            <span>{p.firma.remota ? 'Firmado a distancia, en el móvil del cliente' : 'Firmado en persona, en este móvil'}, el {formatDateTime(p.firma.signedAt)}.</span>
            {p.firma.firmante.dni && <span>Documento: {p.firma.firmante.dni}</span>}
            <span>Huella: {formatHash(p.firma.huella).slice(0, 39)}…</span>
            {integrity === true && <span style={{ color: 'var(--ok)' }}>✓ Comprobado: nada ha cambiado desde la firma.</span>}
            {integrity === false && <span style={{ color: 'var(--danger)' }}>✗ Atención: el registro no coincide con la huella.</span>}
          </div>
        </div>
      )}

      <ErrorBox message={error} />

      {p.estado !== 'firmado' && (
        <div className="list">
          <Link to={`/p/${p.id}/enviar`} className="btn primary block">{p.estado === 'enviado' ? 'Reenviar enlace por WhatsApp' : 'Enviar para firmar (WhatsApp)'}</Link>
          <Link to={`/p/${p.id}/firmar`} className="btn dark block">Firmar aquí, en persona</Link>
        </div>
      )}
      <div className="btn-row">
        <button type="button" className="btn secondary" onClick={pdf} disabled={busy}>{p.firma ? 'PDF firmado' : 'PDF'}</button>
        {p.estado !== 'firmado'
          ? <Link to={`/p/${p.id}/editar`} className="btn secondary">Editar</Link>
          : <button type="button" className="btn secondary" onClick={duplicate} disabled={busy}>Duplicar</button>}
      </div>

      <PresupuestoView s={snapshot} pdfSlot={snapshot.pdf && <PdfSlot bytes={archivo.bytes} error={archivo.error} paginas={snapshot.pdf.paginas} />} />

      <div className="card">
        <div className="field">
          <label htmlFor="nota">Nota privada</label>
          <textarea id="nota" rows={3} value={nota} onChange={(e) => { setNota(e.target.value); setNotaSaved(false); }} placeholder="Solo la ves tú. No sale en el presupuesto." />
        </div>
        <button type="button" className="btn secondary block" onClick={saveNota} disabled={busy || nota === p.notaPrivada}>{notaSaved && nota === p.notaPrivada ? 'Nota guardada' : 'Guardar nota'}</button>
      </div>

      {p.estado !== 'firmado' && (
        <div className="list">
          <button type="button" className="btn secondary block" onClick={duplicate} disabled={busy}>Duplicar</button>
          {p.estado === 'enviado' && <button type="button" className="btn secondary block" onClick={cancel} disabled={busy}>Anular envío</button>}
          <button type="button" className="btn danger block" onClick={remove} disabled={busy}>Borrar presupuesto</button>
        </div>
      )}
    </Screen>
  );
}
