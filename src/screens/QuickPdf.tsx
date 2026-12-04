import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { db } from '../db/db';
import { createEnvio, getSettings, nextNumero, RepoError, savePresupuesto } from '../db/repo';
import { ErrorBox, TextField } from '../components/Fields';
import { Loading, Screen } from '../components/Layout';
import { importPdfFile, tituloDesdeArchivo } from '../components/pdfFile';
import { useArchivo } from '../components/useArchivo';
import { formatBytes } from '../lib/browser';
import { CloudError, PDF_SERVER, uploadPdf } from '../lib/cloud';
import { todayMadrid } from '../lib/dates';
import { mensajeEnvio } from '../lib/mensaje';
import { formatCents, parseEurosToCents } from '../lib/money';
import { suggestPdfTotal } from '../lib/pdftotal';
import { EMPTY_CLIENTE, empresaReady, validatePresupuesto, type Errors, type PresupuestoInput } from '../lib/presupuesto';
import { makeSignLink, waUrl } from '../lib/remote';
import type { Cliente, PdfAdjunto } from '../lib/types';

/**
 * Atajo: adjuntar un presupuesto en PDF y mandarlo a firmar en un solo paso.
 * Solo pide lo imprescindible (cliente, teléfono y total); el resto se rellena solo
 * y se puede cambiar después desde el presupuesto.
 */
export default function QuickPdf() {
  const location = useLocation();
  const navigate = useNavigate();
  const settings = useLiveQuery(() => getSettings(db));
  const all = useLiveQuery(() => db.presupuestos.toArray());
  const [pdf, setPdf] = useState<PdfAdjunto | undefined>((location.state as { pdf?: PdfAdjunto } | null)?.pdf);
  const [nombre, setNombre] = useState('');
  const [tel, setTel] = useState('');
  const [total, setTotal] = useState('');
  const [leido, setLeido] = useState(false);
  const [obra, setObra] = useState(pdf ? tituloDesdeArchivo(pdf.nombre) : '');
  const [errors, setErrors] = useState<Errors>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<'pdf' | 'enviar' | 'persona' | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [ready, setReady] = useState<{ text: string; tel: string; id: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const archivo = useArchivo(pdf);

  // Intenta leer el total del PDF para no tener que escribirlo.
  const touchedTotal = useRef(false);
  useEffect(() => {
    if (!archivo.bytes) return;
    let alive = true;
    suggestPdfTotal(archivo.bytes).then((c) => {
      if (!alive || touchedTotal.current) return;
      setTotal(c ? formatCents(c).replace(/\s*€$/, '') : '');
      setLeido(!!c);
    });
    return () => {
      alive = false;
    };
  }, [archivo.bytes]);

  // Clientes anteriores para autocompletar el teléfono.
  const clientes = useMemo(() => {
    const m = new Map<string, Cliente>();
    for (const p of [...(all ?? [])].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))) if (p.cliente.nombre.trim()) m.set(p.cliente.nombre.trim(), p.cliente);
    return m;
  }, [all]);
  const known = clientes.get(nombre.trim());

  const clear = (...keys: string[]) => (setMsg(null), setErrors((e) => {
    if (!keys.some((k) => k in e)) return e;
    const n = { ...e };
    for (const k of keys) delete n[k];
    return n;
  }));

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy('pdf');
    clear('pdf');
    try {
      const nuevo = await importPdfFile(file);
      setPdf(nuevo);
      touchedTotal.current = false;
      setTotal('');
      setLeido(false);
      if (!obra.trim() || (pdf && obra === tituloDesdeArchivo(pdf.nombre))) setObra(tituloDesdeArchivo(nuevo.nombre));
      setSavedId(null);
    } catch (e) {
      setErrors((er) => ({ ...er, pdf: e instanceof Error ? e.message : 'No se ha podido adjuntar el PDF.' }));
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  if (!settings || !all) return <Screen title="Enviar PDF para firmar" back="/"><Loading /></Screen>;

  if (!empresaReady(settings)) {
    return (
      <Screen title="Enviar PDF para firmar" back="/">
        <div className="alert warn">Antes de enviar, pon en Ajustes el nombre y el teléfono de tu empresa. A ese teléfono te devolverá el cliente la firma.</div>
        <Link to="/ajustes" className="btn primary block">Ir a Ajustes</Link>
      </Screen>
    );
  }

  /** Guarda el presupuesto (una sola vez: si se reintenta, se actualiza el mismo). */
  const save = async (): Promise<string | null> => {
    const cliente: Cliente = { ...EMPTY_CLIENTE, ...(known ?? {}), nombre, telefono: tel.trim() || known?.telefono || '' };
    const tot = parseEurosToCents(total);
    const errs: Errors = {};
    if (!pdf) errs.pdf = 'Elige el PDF del presupuesto.';
    if (!tot.ok || tot.value <= 0) errs.totalPdf = total.trim() ? (tot.ok ? 'El total tiene que ser mayor que cero.' : tot.error) : 'Indica el importe total del PDF (con IVA).';
    const otros = all.filter((p) => p.id !== savedId).map((p) => p.numero);
    const existing = savedId ? all.find((p) => p.id === savedId) : undefined;
    const input: PresupuestoInput = {
      numero: existing?.numero ?? (await nextNumero(db)), fecha: existing?.fecha ?? todayMadrid(), validezDias: settings.validezDias,
      cliente, obra: { titulo: obra, direccion: '' }, partidas: [], ivaPct: 0, condiciones: '',
      pdf, totalPdfCents: tot.ok ? tot.value : undefined,
    };
    for (const [k, v] of Object.entries(validatePresupuesto(input, otros))) errs[k] ??= v;
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setMsg('Revisa los campos marcados en rojo.');
      setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
      return null;
    }
    const id = await savePresupuesto(db, input, savedId ?? undefined);
    setSavedId(id);
    return id;
  };

  const run = async (kind: 'enviar' | 'persona', fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    setMsg(null);
    try {
      await fn();
    } catch (err) {
      setMsg(err instanceof RepoError || err instanceof CloudError ? err.message : 'No se ha podido completar. Inténtalo otra vez.');
    } finally {
      setBusy(null);
    }
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    void run('enviar', async () => {
      const id = await save();
      if (!id) return;
      const envio = await createEnvio(db, id, tel.trim() || known?.telefono || '', PDF_SERVER ? (bytes, clave) => uploadPdf(PDF_SERVER, clave, bytes) : undefined);
      const link = await makeSignLink(envio.id, envio.snapshot, envio.remoto);
      setReady({ text: mensajeEnvio(envio.snapshot, link), tel: envio.telefono, id });
    });
  };

  const inPerson = () => run('persona', async () => {
    const id = await save();
    if (id) navigate(`/p/${id}/firmar`, { replace: true });
  });

  const copy = async () => {
    if (!ready) return;
    try {
      await navigator.clipboard.writeText(ready.text);
      setCopied(true);
    } catch {
      setMsg('No se ha podido copiar. Usa el botón de WhatsApp.');
    }
  };

  if (ready) {
    return (
      <Screen title="Enviar PDF para firmar" back="/">
        <div className="list">
          <div className="alert ok" role="status">Listo. Pulsa el botón y envía el mensaje en WhatsApp.</div>
          <a className="btn primary block" href={waUrl(ready.tel, ready.text)} target="_blank" rel="noopener noreferrer">
            Abrir WhatsApp{ready.tel ? ` (${ready.tel})` : ''}
          </a>
          <button type="button" className="btn secondary block" onClick={copy}>{copied ? 'Mensaje copiado' : 'Copiar mensaje (para email u otra app)'}</button>
          <ErrorBox message={msg} />
          <Link to={`/p/${ready.id}`} replace className="btn secondary block">Ver el presupuesto</Link>
        </div>
      </Screen>
    );
  }

  return (
    <Screen title="Enviar PDF para firmar" back="/">
      <form className="list" onSubmit={send} noValidate>
        <div className="card">
          {pdf ? (
            <div className="doc-file" data-testid="pdf-adjunto">
              <span className="ico">PDF</span>
              <span className="meta"><strong>{pdf.nombre}</strong><span className="muted small">{pdf.paginas} {pdf.paginas === 1 ? 'página' : 'páginas'} · {formatBytes(pdf.bytes)}</span></span>
            </div>
          ) : <p className="small muted">Elige el presupuesto en PDF que ya tienes hecho. El cliente lo verá entero y firmará con el dedo.</p>}
          <button type="button" className={`btn ${pdf ? 'secondary' : 'primary'} block`} onClick={() => fileRef.current?.click()} disabled={busy !== null}>
            {busy === 'pdf' ? 'Leyendo el PDF…' : pdf ? 'Cambiar PDF' : 'Elegir PDF'}
          </button>
          <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="visually-hidden" aria-label="Archivo PDF del presupuesto" onChange={(e) => choose(e.target.files?.[0])} />
          {errors.pdf && <div className="alert error" role="alert">{errors.pdf}</div>}
        </div>

        <div className="card">
          <TextField label="Cliente" value={nombre} onChange={(v) => { clear('clienteNombre'); setNombre(v); }} error={errors.clienteNombre} list="clientes" autoComplete="off" placeholder="Nombre o empresa" />
          <datalist id="clientes">{[...clientes.keys()].map((n) => <option key={n} value={n} />)}</datalist>
          <TextField label="WhatsApp del cliente" type="tel" inputMode="tel" value={tel} onChange={(v) => { clear('clienteTelefono'); setTel(v); }} error={errors.clienteTelefono}
            placeholder={known?.telefono || ''} hint={known?.telefono && !tel.trim() ? `Se usará ${known.telefono}.` : 'Si lo dejas vacío, eliges el chat en WhatsApp.'} />
          <TextField label="Total del presupuesto, IVA incluido (€)" value={total} inputMode="decimal" placeholder="0,00" error={errors.totalPdf}
            onChange={(v) => { touchedTotal.current = true; setLeido(false); clear('totalPdf'); setTotal(v); }}
            hint={leido ? 'Leído del PDF: compruébalo. El cliente acepta este importe al firmar.' : 'El cliente acepta este importe al firmar.'} />
          <TextField label="Obra" value={obra} onChange={(v) => { clear('obraTitulo'); setObra(v); }} error={errors.obraTitulo} placeholder="Reforma de baño" />
        </div>

        <ErrorBox message={msg} />
        <button type="submit" className="btn primary block" disabled={busy !== null}>
          {busy === 'enviar' ? 'Subiendo el PDF…' : 'Enviar por WhatsApp para firmar'}
        </button>
        <button type="button" className="btn secondary block" onClick={inPerson} disabled={busy !== null}>
          {busy === 'persona' ? 'Preparando…' : 'Firmar aquí, en persona'}
        </button>
        <p className="muted small">El PDF viaja cifrado: solo puede abrirlo quien tenga el enlace. Número, fecha y validez se ponen solos; puedes cambiarlos luego desde el presupuesto.</p>
      </form>
    </Screen>
  );
}
