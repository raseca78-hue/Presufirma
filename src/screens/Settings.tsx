import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState, type FormEvent } from 'react';
import { db } from '../db/db';
import { ensureClave, eraseAll, getSettings, saveSettings } from '../db/repo';
import { CloudError, PDF_SERVER, serverStatus } from '../lib/cloud';
import { BackupError, exportAll, importAll, parseBackup } from '../db/backup';
import { TextArea, TextField } from '../components/Fields';
import { Loading, Screen } from '../components/Layout';
import { SignaturePad, type SignaturePadHandle } from '../components/SignaturePad';
import { downloadBlob } from '../lib/browser';
import { parseIvaPct } from '../lib/money';
import { DEFAULT_CONDICIONES } from '../lib/presupuesto';
import { checkEmail, checkNif, checkPhone, clean, type FieldErrors } from '../lib/validation';
import type { Settings as S } from '../lib/types';

type Msg = { kind: 'ok' | 'error'; text: string };

export default function Settings() {
  const stored = useLiveQuery(() => getSettings(db));
  const [msg, setMsg] = useState<Msg | null>(null);
  if (!stored) return <Screen title="Ajustes"><Loading /></Screen>;
  return <Inner key={JSON.stringify(stored)} initial={stored} msg={msg} setMsg={setMsg} />;
}

function Inner({ initial, msg, setMsg }: { initial: S; msg: Msg | null; setMsg: (m: Msg | null) => void }) {
  const [f, setF] = useState({ ...initial, iva: String(initial.ivaPct).replace('.', ','), validez: String(initial.validezDias) });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [sigValid, setSigValid] = useState(false);
  const [editSig, setEditSig] = useState(false);
  const pad = useRef<SignaturePadHandle>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const iva = parseIvaPct(f.iva);
    const validez = /^\d{1,3}$/.test(f.validez.trim()) ? Number(f.validez) : NaN;
    const errs = clean({
      nombreComercial: f.nombreComercial.trim() ? undefined : 'Indica el nombre de la empresa.',
      telefono: !f.telefono.trim() ? 'Indica el teléfono: a él te llegarán las firmas.' : checkPhone(f.telefono),
      nif: checkNif(f.nif),
      email: checkEmail(f.email),
      iva: iva.ok ? undefined : iva.error,
      validez: validez >= 1 && validez <= 365 ? undefined : 'Entre 1 y 365 días.',
    });
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setMsg({ kind: 'error', text: 'Revisa los campos marcados.' });
      return;
    }
    try {
      const { iva: _i, validez: _v, id: _id, ...rest } = f;
      await saveSettings(db, { ...rest, nif: f.nif.trim().toUpperCase(), ivaPct: iva.ok ? iva.value : 21, validezDias: validez });
      setMsg({ kind: 'ok', text: 'Datos guardados.' });
    } catch {
      setMsg({ kind: 'error', text: 'No se han podido guardar los datos.' });
    }
  };

  const saveSig = async (png: string | undefined) => {
    try {
      await saveSettings(db, { ...initial, firmaEmpresaPng: png });
      setMsg({ kind: 'ok', text: png ? 'Firma guardada. Saldrá en los presupuestos que se firmen a partir de ahora.' : 'Firma quitada.' });
    } catch {
      setMsg({ kind: 'error', text: 'No se ha podido guardar la firma.' });
    }
  };

  const doExport = async () => {
    setBusy(true);
    try {
      const data = await exportAll(db);
      downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), `presufirma-copia-${new Date().toISOString().slice(0, 10)}.json`);
      setMsg({ kind: 'ok', text: 'Copia de seguridad descargada. Guárdala en un sitio seguro (iCloud, Drive…).' });
    } catch {
      setMsg({ kind: 'error', text: 'No se ha podido crear la copia de seguridad.' });
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const backup = parseBackup(await file.text());
      if (window.confirm(`Esta copia tiene ${backup.presupuestos.length} presupuestos. Sustituirá TODOS los datos actuales. ¿Continuar?`)) {
        await importAll(db, backup);
        setMsg({ kind: 'ok', text: 'Copia restaurada.' });
      }
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof BackupError ? e.message : 'No se ha podido restaurar la copia.' });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const doErase = async () => {
    if (!window.confirm('Se borrarán TODOS los presupuestos, también los firmados, y tus datos. Haz antes una copia de seguridad. ¿Borrar todo?')) return;
    if (!window.confirm('¿Seguro? No se puede deshacer.')) return;
    try {
      await eraseAll(db);
      setMsg({ kind: 'ok', text: 'Todo borrado.' });
    } catch {
      setMsg({ kind: 'error', text: 'No se ha podido borrar.' });
    }
  };

  return (
    <Screen title="Ajustes">
      {msg && <div className={`alert ${msg.kind === 'ok' ? 'ok' : 'error'}`} role={msg.kind === 'ok' ? 'status' : 'alert'}>{msg.text}</div>}
      <form className="list" onSubmit={save} noValidate>
        <h2 className="section-title">Tu empresa</h2>
        <div className="card">
          <TextField label="Nombre comercial" value={f.nombreComercial} onChange={set('nombreComercial')} error={errors.nombreComercial} />
          <TextField label="Titular o razón social" value={f.titular} onChange={set('titular')} />
          <div className="grid2">
            <TextField label="NIF / CIF" value={f.nif} onChange={set('nif')} error={errors.nif} autoCapitalize="characters" />
            <TextField label="Teléfono (WhatsApp)" type="tel" inputMode="tel" value={f.telefono} onChange={set('telefono')} error={errors.telefono} />
          </div>
          <TextField label="Email" type="email" inputMode="email" value={f.email} onChange={set('email')} error={errors.email} />
          <TextField label="Dirección" value={f.direccion} onChange={set('direccion')} />
          <TextField label="Localidad" value={f.localidad} onChange={set('localidad')} />
        </div>
        <h2 className="section-title">Para presupuestos nuevos</h2>
        <div className="card">
          <div className="grid2">
            <TextField label="IVA (%)" inputMode="decimal" value={f.iva} onChange={set('iva')} error={errors.iva} />
            <TextField label="Validez (días)" inputMode="numeric" value={f.validez} onChange={set('validez')} error={errors.validez} />
          </div>
          <TextArea label="Condiciones" rows={6} value={f.condiciones} onChange={set('condiciones')} />
          {f.condiciones !== DEFAULT_CONDICIONES && <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => set('condiciones')(DEFAULT_CONDICIONES)}>Restaurar condiciones de ejemplo</button>}
        </div>
        <button type="submit" className="btn primary block">Guardar datos</button>
      </form>

      <h2 className="section-title">Tu firma</h2>
      <div className="card">
        <p className="small muted">Se añade junto a la del cliente en los presupuestos que se firmen.</p>
        {initial.firmaEmpresaPng && !editSig ? (
          <>
            <img className="sig-img" src={initial.firmaEmpresaPng} alt="Firma de la empresa" />
            <div className="btn-row">
              <button type="button" className="btn secondary" onClick={() => setEditSig(true)}>Cambiar</button>
              <button type="button" className="btn danger" onClick={() => saveSig(undefined)}>Quitar</button>
            </div>
          </>
        ) : (
          <>
            <SignaturePad ref={pad} label="Firma de la empresa" onChange={setSigValid} />
            <button type="button" className="btn secondary block" disabled={!sigValid}
              onClick={() => { const png = pad.current?.toPng(); if (png) { setEditSig(false); saveSig(png); } }}>Guardar firma</button>
          </>
        )}
      </div>

      {PDF_SERVER && <ServerCard clave={initial.claveServidor} />}

      <h2 className="section-title">Tus datos</h2>
      <div className="card">
        <p className="small muted">Todo se guarda solo en este móvil, sin servidores. Haz una copia de seguridad de vez en cuando.</p>
        <button type="button" className="btn secondary block" onClick={doExport} disabled={busy}>Descargar copia de seguridad</button>
        <button type="button" className="btn secondary block" onClick={() => fileRef.current?.click()} disabled={busy}>Restaurar copia</button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="visually-hidden" onChange={(e) => doImport(e.target.files?.[0])} aria-label="Archivo de copia" />
        <button type="button" className="btn danger block" onClick={doErase} disabled={busy}>Borrar todo</button>
      </div>
      <p className="muted small" style={{ textAlign: 'center' }}>PresuFirma {__APP_VERSION__}</p>
    </Screen>
  );
}

/** Estado del servidor de PDF y clave de este móvil (para usar la app en otro móvil). */
function ServerCard({ clave }: { clave?: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const check = async () => {
    setBusy(true);
    try {
      const k = await ensureClave(db);
      const st = await serverStatus(PDF_SERVER, k);
      setStatus(!st.reclamado ? 'Conectado. Quedará vinculado a este móvil al enviar el primer PDF.' : st.tuyo ? 'Conectado y vinculado a este móvil.' : 'El servidor está vinculado a otro móvil: copia aquí la clave de ese móvil.');
    } catch (e) {
      setStatus(e instanceof CloudError ? e.message : 'No se ha podido comprobar.');
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(value.trim())) return setStatus('La clave no es válida (43 caracteres).');
    await saveSettings(db, { ...(await getSettings(db)), claveServidor: value.trim() });
    setEditing(false);
  };
  return (
    <>
      <h2 className="section-title">Envío de PDF a distancia</h2>
      <div className="card">
        <p className="small muted">Los PDF se suben cifrados a tu servidor de Cloudflare y solo los puede abrir quien tenga el enlace.</p>
        <button type="button" className="btn secondary block" onClick={check} disabled={busy}>{busy ? 'Comprobando…' : 'Comprobar conexión'}</button>
        {status && <p className="small" role="status">{status}</p>}
        {clave && !editing && (
          <p className="small muted" style={{ overflowWrap: 'anywhere' }}>
            Clave de este móvil: <code>{clave.slice(0, 6)}…{clave.slice(-4)}</code>{' '}
            <button type="button" className="link-btn" onClick={() => navigator.clipboard?.writeText(clave).then(() => setStatus('Clave copiada.'), () => setStatus('No se ha podido copiar.'))}>Copiar</button>
          </p>
        )}
        {editing ? (
          <>
            <TextField label="Clave del otro móvil" value={value} onChange={setValue} autoComplete="off" />
            <button type="button" className="btn secondary block" onClick={save}>Guardar clave</button>
          </>
        ) : (
          <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setEditing(true)}>Usar la clave de otro móvil</button>
        )}
      </div>
    </>
  );
}
