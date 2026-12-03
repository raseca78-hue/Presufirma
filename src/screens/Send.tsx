import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { db } from '../db/db';
import { createEnvio, getSettings, RepoError } from '../db/repo';
import { ErrorBox, TextField } from '../components/Fields';
import { Loading, NotFound, Screen } from '../components/Layout';
import { formatCents, snapshotTotals } from '../lib/money';
import { empresaReady } from '../lib/presupuesto';
import { makeSignLink, waUrl } from '../lib/remote';
import { CloudError, PDF_SERVER, uploadPdf } from '../lib/cloud';
import { checkPhone } from '../lib/validation';
import type { Snapshot } from '../lib/types';

function message(s: Snapshot, link: string): string {
  const nombre = s.cliente.nombre.trim().split(/\s+/)[0];
  const total = formatCents(snapshotTotals(s).totalCents);
  return (
    `Hola ${nombre}, te envío el presupuesto nº ${s.numero} de «${s.obra.titulo}» (total ${total}). ` +
    `Puedes verlo y firmarlo desde el móvil en este enlace:\n\n${link}\n\n` +
    `Cuando firmes, pulsa «Enviar firma» para que me llegue.\n\n${s.empresa.nombreComercial}`
  );
}

export default function Send() {
  const { id = '' } = useParams();
  const data = useLiveQuery(async () => ({ p: (await db.presupuestos.get(id)) ?? null, settings: await getSettings(db) }), [id]);
  const [tel, setTel] = useState<string | null>(null);
  const [telError, setTelError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState<{ text: string; tel: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!data) return <Screen title="Enviar" back={`/p/${id}`}><Loading /></Screen>;
  const { p, settings } = data;
  if (!p) return <NotFound what="Este presupuesto" back="/presupuestos" />;
  if (p.estado === 'firmado') return <Screen title="Enviar" back={`/p/${id}`}><div className="alert ok">Este presupuesto ya está firmado.</div></Screen>;
  if (!empresaReady(settings)) {
    return (
      <Screen title="Enviar para firmar" back={`/p/${id}`}>
        <div className="alert warn">Antes de enviar, pon en Ajustes el nombre y el teléfono de tu empresa. A ese teléfono te devolverá el cliente la firma.</div>
        <Link to="/ajustes" className="btn primary block">Ir a Ajustes</Link>
      </Screen>
    );
  }
  if (p.pdf && !PDF_SERVER && p.estado !== 'enviado') {
    return (
      <Screen title="Enviar para firmar" back={`/p/${id}`}>
        <div className="alert warn">El envío a distancia de presupuestos en PDF todavía no está activado (falta conectar el servidor de Cloudflare). Mientras tanto puedes firmarlo en persona.</div>
        <Link to={`/p/${id}/firmar`} className="btn primary block">Firmar aquí, en persona</Link>
      </Screen>
    );
  }
  const phone = tel ?? p.envio?.telefono ?? p.cliente.telefono;

  const prepare = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const te = checkPhone(phone);
    setTelError(te);
    if (te) return;
    setBusy(true);
    setError(null);
    try {
      const envio = await createEnvio(db, id, phone, PDF_SERVER ? (bytes, clave) => uploadPdf(PDF_SERVER, clave, bytes) : undefined);
      const link = await makeSignLink(envio.id, envio.snapshot, envio.remoto);
      setReady({ text: message(envio.snapshot, link), tel: envio.telefono });
    } catch (err) {
      setError(err instanceof RepoError || err instanceof CloudError ? err.message : 'No se ha podido preparar el enlace.');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!ready) return;
    try {
      await navigator.clipboard.writeText(ready.text);
      setCopied(true);
    } catch {
      setError('No se ha podido copiar. Usa el botón de WhatsApp.');
    }
  };

  return (
    <Screen title="Enviar para firmar" back={`/p/${id}`}>
      {!ready ? (
        <form className="card" onSubmit={prepare} noValidate>
          <p className="small">El cliente recibirá un enlace por WhatsApp para ver el presupuesto y firmarlo con el dedo en su móvil. Su firma te llegará de vuelta por WhatsApp.</p>
          <TextField label="Teléfono del cliente" type="tel" inputMode="tel" value={phone} onChange={(v) => { setTel(v); setReady(null); }} error={telError}
            hint="Déjalo vacío para elegir el chat en WhatsApp." />
          <ErrorBox message={error} />
          {p.pdf && !p.envio && <p className="muted small">El PDF se sube cifrado: solo podrá abrirlo quien tenga el enlace.</p>}
          <button type="submit" className="btn primary block" disabled={busy}>{busy ? (p.pdf ? 'Subiendo el PDF…' : 'Preparando…') : 'Preparar envío'}</button>
        </form>
      ) : (
        <div className="list">
          <div className="alert ok" role="status">Enlace preparado. Pulsa el botón y envía el mensaje en WhatsApp.</div>
          <a className="btn primary block" href={waUrl(ready.tel, ready.text)} target="_blank" rel="noopener noreferrer">
            Abrir WhatsApp{ready.tel ? ` (${ready.tel})` : ''}
          </a>
          <button type="button" className="btn secondary block" onClick={copy}>{copied ? 'Mensaje copiado' : 'Copiar mensaje (para email u otra app)'}</button>
          <ErrorBox message={error} />
          <Link to={`/p/${id}`} className="btn secondary block">Volver al presupuesto</Link>
        </div>
      )}
    </Screen>
  );
}
