import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '../db/db';
import { addArchivo, newDraft, newPartida, RepoError, savePresupuesto } from '../db/repo';
import { ErrorBox, TextArea, TextField } from '../components/Fields';
import { Loading, NotFound, Screen } from '../components/Layout';
import { IconDown, IconPlus, IconTrash, IconUp } from '../components/icons';
import {
  centsToInput, computeTotals, formatCents, lineTotalCents, milliToInput, parseEurosToCents, parseIvaPct, parseQuantityToMilli,
} from '../lib/money';
import { MAX_PDF_BYTES, validatePresupuesto, type Errors, type PresupuestoInput } from '../lib/presupuesto';
import { inspectPdf, PdfError } from '../lib/pdfdoc';
import { formatBytes } from '../lib/browser';
import { UNIDADES, type Cliente, type PdfAdjunto, type Presupuesto } from '../lib/types';

interface Row { id: string; concepto: string; cantidad: string; unidad: string; precio: string }
interface Form {
  modo: 'partidas' | 'pdf';
  pdf?: PdfAdjunto;
  totalPdf: string;
  numero: string; fecha: string; validez: string; iva: string; condiciones: string;
  cliente: Cliente; obra: { titulo: string; direccion: string }; partidas: Row[];
}

const toForm = (p: PresupuestoInput): Form => ({
  modo: p.pdf ? 'pdf' : 'partidas', pdf: p.pdf, totalPdf: p.totalPdfCents !== undefined ? centsToInput(p.totalPdfCents) : '',
  numero: p.numero, fecha: p.fecha, validez: String(p.validezDias), iva: String(p.ivaPct).replace('.', ','), condiciones: p.condiciones,
  cliente: { ...p.cliente }, obra: { ...p.obra },
  partidas: (p.partidas.length ? p.partidas : [newPartida()]).map((x) => ({ id: x.id, concepto: x.concepto, cantidad: milliToInput(x.cantidadMilli), unidad: x.unidad, precio: centsToInput(x.precioCents) })),
});

const emptyRow = (): Row => {
  const p = newPartida();
  return { id: p.id, concepto: '', cantidad: '1', unidad: p.unidad, precio: '' };
};

const DRAFT_KEY = (id?: string) => `presufirma-editor-${id ?? 'nuevo'}`;

function readDraft(id?: string): Form | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY(id));
    return raw ? (JSON.parse(raw) as Form) : null;
  } catch {
    return null;
  }
}

/** Convierte el formulario en datos y junta todos los errores por campo. */
function parseForm(f: Form, otrosNumeros: string[]): { input: PresupuestoInput | null; errors: Errors } {
  const errors: Errors = {};
  const validez = /^\d{1,3}$/.test(f.validez.trim()) ? Number(f.validez.trim()) : NaN;
  if (f.modo === 'pdf') {
    const tot = parseEurosToCents(f.totalPdf);
    if (!tot.ok) errors.totalPdf = f.totalPdf.trim() ? tot.error : 'Indica el importe total del PDF (con IVA).';
    if (!f.pdf) errors.pdf = 'Adjunta el PDF del presupuesto.';
    const input: PresupuestoInput = {
      numero: f.numero, fecha: f.fecha, validezDias: validez, cliente: f.cliente, obra: f.obra, partidas: [], ivaPct: 0,
      condiciones: f.condiciones, pdf: f.pdf, totalPdfCents: tot.ok ? tot.value : undefined,
    };
    for (const [k, v] of Object.entries(validatePresupuesto(input, otrosNumeros))) errors[k] ??= v;
    return { input: Object.keys(errors).length === 0 ? input : null, errors };
  }
  const iva = parseIvaPct(f.iva);
  if (!iva.ok) errors.iva = iva.error;
  const partidas = f.partidas.map((r) => {
    const q = parseQuantityToMilli(r.cantidad);
    const pr = parseEurosToCents(r.precio, { allowNegative: true });
    if (!q.ok) errors[`${r.id}-cantidad`] = q.error;
    if (!pr.ok) errors[`${r.id}-precio`] = pr.error;
    if (!r.unidad.trim()) errors[`${r.id}-unidad`] = 'Unidad.';
    return { id: r.id, concepto: r.concepto, unidad: r.unidad.trim(), cantidadMilli: q.ok ? q.value : 1000, precioCents: pr.ok ? pr.value : 0 };
  });
  const input: PresupuestoInput = {
    numero: f.numero, fecha: f.fecha, validezDias: validez, cliente: f.cliente, obra: f.obra, partidas,
    ivaPct: iva.ok ? iva.value : 0, condiciones: f.condiciones,
  };
  // validatePresupuesto numera las partidas por posición: se pasan a su id para que el error siga a la partida si se reordena.
  for (const [k, v] of Object.entries(validatePresupuesto(input, otrosNumeros))) {
    const m = /^partida-(\d+)$/.exec(k);
    errors[m ? `${f.partidas[Number(m[1])].id}-concepto` : k] ??= v;
  }
  return { input: Object.keys(errors).length === 0 ? input : null, errors };
}

export default function Editor() {
  const { id } = useParams();
  const existing = useLiveQuery(async () => (id ? (await db.presupuestos.get(id)) ?? null : null), [id]);
  const [initial, setInitial] = useState<{ form: Form; restored: boolean; estado?: Presupuesto['estado'] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (initial || (id && existing === undefined)) return;
    (async () => {
      try {
        const draft = readDraft(id);
        if (id) {
          if (!existing) return;
          setInitial({ form: draft ?? toForm(existing), restored: !!draft, estado: existing.estado });
        } else {
          setInitial({ form: draft ?? toForm(await newDraft(db)), restored: !!draft });
        }
      } catch {
        setLoadError('No se ha podido preparar el presupuesto.');
      }
    })();
  }, [id, existing, initial]);

  if (loadError) return <Screen title="Presupuesto" back="/"><ErrorBox message={loadError} /></Screen>;
  if (id && existing === null) return <NotFound what="Este presupuesto" back="/presupuestos" />;
  if (existing?.estado === 'firmado') {
    return (
      <Screen title="Editar presupuesto" back={`/p/${id}`}>
        <div className="alert warn">Este presupuesto ya está firmado y no se puede cambiar. Desde el presupuesto puedes duplicarlo para hacer uno nuevo.</div>
      </Screen>
    );
  }
  if (!initial) return <Screen title={id ? 'Editar presupuesto' : 'Nuevo presupuesto'} back={id ? `/p/${id}` : '/'}><Loading /></Screen>;
  return <EditorForm id={id} initial={initial.form} restored={initial.restored} estado={initial.estado} onReset={() => { localStorage.removeItem(DRAFT_KEY(id)); setInitial(null); }} />;
}

function EditorForm({ id, initial, restored, estado, onReset }: { id?: string; initial: Form; restored: boolean; estado?: Presupuesto['estado']; onReset: () => void }) {
  const navigate = useNavigate();
  const [f, setF] = useState<Form>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const touched = useRef(false);
  const all = useLiveQuery(() => db.presupuestos.toArray());

  // Guarda lo que se va escribiendo, por si se cierra la app o se sale sin querer.
  useEffect(() => {
    if (!touched.current) return;
    try {
      localStorage.setItem(DRAFT_KEY(id), JSON.stringify(f));
    } catch {
      // Sin espacio o en modo privado: no pasa nada, solo no se recupera.
    }
  }, [f, id]);

  const update = (fn: (s: Form) => Form) => {
    touched.current = true;
    setMsg(null);
    setF(fn);
  };
  const clearError = (...keys: string[]) => setErrors((e) => {
    if (!keys.some((k) => k in e)) return e;
    const n = { ...e };
    for (const k of keys) delete n[k];
    return n;
  });
  const CLIENTE_ERR: Partial<Record<keyof Cliente, string>> = { nombre: 'clienteNombre', nif: 'clienteNif', telefono: 'clienteTelefono', email: 'clienteEmail' };
  const setCliente = (k: keyof Cliente) => (v: string) => {
    if (CLIENTE_ERR[k]) clearError(CLIENTE_ERR[k]);
    update((s) => ({ ...s, cliente: { ...s.cliente, [k]: v } }));
  };
  const setRow = (i: number, k: keyof Row) => (v: string) => {
    clearError(`${f.partidas[i].id}-${k}`, 'partidas');
    update((s) => ({ ...s, partidas: s.partidas.map((r, j) => (j === i ? { ...r, [k]: v } : r)) }));
  };
  const move = (i: number, d: -1 | 1) => update((s) => {
    const p = [...s.partidas];
    [p[i], p[i + d]] = [p[i + d], p[i]];
    return { ...s, partidas: p };
  });
  const remove = (i: number) => {
    const r = f.partidas[i];
    if ((r.concepto.trim() || r.precio.trim()) && !window.confirm(`¿Quitar la partida ${i + 1}?`)) return;
    update((s) => ({ ...s, partidas: s.partidas.filter((_, j) => j !== i) }));
  };
  const add = () => {
    clearError('partidas');
    update((s) => ({ ...s, partidas: [...s.partidas, emptyRow()] }));
    setTimeout(() => {
      const els = document.querySelectorAll<HTMLTextAreaElement>('[data-concepto]');
      els[els.length - 1]?.focus();
    }, 0);
  };

  // Clientes anteriores para autocompletar.
  const clientes = useMemo(() => {
    const m = new Map<string, Cliente>();
    for (const p of [...(all ?? [])].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))) if (p.cliente.nombre.trim()) m.set(p.cliente.nombre.trim(), p.cliente);
    return m;
  }, [all]);
  const onClienteNombre = (v: string) => {
    clearError('clienteNombre');
    const known = clientes.get(v.trim());
    update((s) => {
      const c = { ...s.cliente, nombre: v };
      if (known) {
        for (const k of ['nif', 'telefono', 'email', 'direccion'] as const) if (!c[k].trim()) c[k] = known[k];
      }
      return { ...s, cliente: c };
    });
  };

  const [pdfBusy, setPdfBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const defaultCondiciones = useRef(initial.condiciones);
  const setModo = (modo: Form['modo']) => {
    clearError('partidas');
    update((s) => ({
      ...s, modo,
      // Las condiciones de ejemplo suelen estar ya en el PDF: se quitan al pasar a PDF y vuelven al pasar a partidas.
      condiciones: modo === 'pdf' && s.condiciones === defaultCondiciones.current ? '' : modo === 'partidas' && !s.condiciones.trim() ? defaultCondiciones.current : s.condiciones,
    }));
  };
  const attach = async (file: File | undefined) => {
    if (!file) return;
    setPdfBusy(true);
    clearError('pdf');
    try {
      if (file.size > MAX_PDF_BYTES) throw new PdfError('El PDF pesa más de 15 MB. Reduce su tamaño y vuelve a intentarlo.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { paginas } = await inspectPdf(bytes);
      const pdf = await addArchivo(db, bytes, file.name, paginas);
      update((s) => ({ ...s, pdf }));
    } catch (e) {
      setErrors((er) => ({ ...er, pdf: e instanceof PdfError || e instanceof RepoError ? e.message : 'No se ha podido adjuntar el PDF.' }));
    } finally {
      setPdfBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const totalPdfParsed = parseEurosToCents(f.totalPdf);

  const totals = f.modo === 'pdf' ? { baseCents: 0, ivaCents: 0, totalCents: totalPdfParsed.ok ? totalPdfParsed.value : 0 } : computeTotals(
    f.partidas.map((r) => {
      const q = parseQuantityToMilli(r.cantidad);
      const p = parseEurosToCents(r.precio, { allowNegative: true });
      return { cantidadMilli: q.ok ? q.value : 0, precioCents: p.ok ? p.value : 0 };
    }),
    (() => { const v = parseIvaPct(f.iva); return v.ok ? v.value : 0; })(),
  );

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const otros = (all ?? []).filter((p) => p.id !== id).map((p) => p.numero);
    const { input, errors: errs } = parseForm(f, otros);
    setErrors(errs);
    if (!input) {
      setMsg(errs.partidas ?? 'Revisa los campos marcados en rojo.');
      setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
      return;
    }
    if (estado === 'enviado' && !window.confirm('Este presupuesto ya se envió al cliente. Si lo cambias, el enlace que tiene dejará de valer y tendrás que enviarle uno nuevo. ¿Guardar los cambios?')) return;
    setBusy(true);
    try {
      const newId = await savePresupuesto(db, input, id);
      localStorage.removeItem(DRAFT_KEY(id));
      navigate(`/p/${newId}`, { replace: true });
    } catch (err) {
      setMsg(err instanceof RepoError ? err.message : 'No se ha podido guardar.');
      setBusy(false);
    }
  };

  return (
    <Screen title={id ? 'Editar presupuesto' : 'Nuevo presupuesto'} back={id ? `/p/${id}` : '/'}>
      <form className="list" onSubmit={save} noValidate>
        {restored && (
          <div className="alert ok">
            Se ha recuperado lo que estabas escribiendo.{' '}
            <button type="button" className="link-btn" onClick={onReset}>Descartar cambios</button>
          </div>
        )}
        {estado === 'enviado' && <div className="alert warn">Ya enviado al cliente: si guardas cambios, tendrás que enviarle el enlace nuevo.</div>}

        <h2 className="section-title">Cliente</h2>
        <div className="card">
          <TextField label="Nombre o empresa" value={f.cliente.nombre} onChange={onClienteNombre} error={errors.clienteNombre} list="clientes" autoComplete="off" />
          <datalist id="clientes">{[...clientes.keys()].map((n) => <option key={n} value={n} />)}</datalist>
          <div className="grid2">
            <TextField label="DNI / CIF" value={f.cliente.nif} onChange={setCliente('nif')} error={errors.clienteNif} autoCapitalize="characters" />
            <TextField label="Teléfono" value={f.cliente.telefono} onChange={setCliente('telefono')} error={errors.clienteTelefono} type="tel" inputMode="tel" />
          </div>
          <TextField label="Email" value={f.cliente.email} onChange={setCliente('email')} error={errors.clienteEmail} type="email" inputMode="email" />
          <TextField label="Dirección" value={f.cliente.direccion} onChange={setCliente('direccion')} />
        </div>

        <h2 className="section-title">Obra</h2>
        <div className="card">
          <TextField label="Descripción breve" placeholder="Reforma de baño" value={f.obra.titulo} onChange={(v) => { clearError('obraTitulo'); update((s) => ({ ...s, obra: { ...s.obra, titulo: v } })); }} error={errors.obraTitulo} />
          <TextField label="Dirección de la obra" value={f.obra.direccion} onChange={(v) => update((s) => ({ ...s, obra: { ...s.obra, direccion: v } }))} />
        </div>

        <h2 className="section-title">Presupuesto</h2>
        <div className="seg-tabs" role="group" aria-label="Tipo de presupuesto">
          <button type="button" aria-pressed={f.modo === 'partidas'} onClick={() => setModo('partidas')}>Escribir partidas</button>
          <button type="button" aria-pressed={f.modo === 'pdf'} onClick={() => setModo('pdf')}>Adjuntar PDF</button>
        </div>
        {f.modo === 'pdf' ? (
          <div className="card">
            <p className="small muted">Adjunta el presupuesto que ya tienes hecho (PresupuestObra, Word, Excel…) exportado en PDF. El cliente lo verá entero y firmará su aceptación.</p>
            {f.pdf ? (
              <div className="doc-file" data-testid="pdf-adjunto">
                <span className="ico">PDF</span>
                <span className="meta"><strong>{f.pdf.nombre}</strong><span className="muted small">{f.pdf.paginas} {f.pdf.paginas === 1 ? 'página' : 'páginas'} · {formatBytes(f.pdf.bytes)}</span></span>
              </div>
            ) : null}
            <button type="button" className={`btn ${f.pdf ? 'secondary' : 'primary'} block`} onClick={() => fileRef.current?.click()} disabled={pdfBusy}>
              {pdfBusy ? 'Leyendo el PDF…' : f.pdf ? 'Cambiar PDF' : 'Elegir PDF'}
            </button>
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="visually-hidden" aria-label="Archivo PDF del presupuesto" onChange={(e) => attach(e.target.files?.[0])} />
            {errors.pdf && <div className="alert error" role="alert">{errors.pdf}</div>}
            <TextField label="Importe total del PDF, IVA incluido (€)" value={f.totalPdf} inputMode="decimal" placeholder="0,00" error={errors.totalPdf}
              onChange={(v) => { clearError('totalPdf'); update((s) => ({ ...s, totalPdf: v })); }}
              hint="Escríbelo igual que en el PDF: el cliente acepta este importe al firmar." />
          </div>
        ) : (
          <>
          <datalist id="unidades">{UNIDADES.map((u) => <option key={u} value={u} />)}</datalist>
          {f.partidas.map((r, i) => {
            const q = parseQuantityToMilli(r.cantidad);
            const p = parseEurosToCents(r.precio, { allowNegative: true });
            return (
              <div key={r.id} className="card partida" data-testid="partida">
                <div className="partida-head">
                  <span className="n">Partida {i + 1}</span>
                  <div className="partida-tools">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir partida ${i + 1}`}><IconUp /></button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === f.partidas.length - 1} aria-label={`Bajar partida ${i + 1}`}><IconDown /></button>
                    <button type="button" className="del" onClick={() => remove(i)} aria-label={`Quitar partida ${i + 1}`}><IconTrash /></button>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`c-${r.id}`}>Concepto</label>
                  <textarea id={`c-${r.id}`} data-concepto rows={2} value={r.concepto} onChange={(e) => setRow(i, 'concepto')(e.target.value)}
                    aria-invalid={errors[`${r.id}-concepto`] ? true : undefined} placeholder="Suministro y colocación de…" />
                  {errors[`${r.id}-concepto`] && <span className="error">{errors[`${r.id}-concepto`]}</span>}
                </div>
                <div className="grid3">
                  <TextField label="Cantidad" value={r.cantidad} onChange={setRow(i, 'cantidad')} inputMode="decimal" error={errors[`${r.id}-cantidad`]} />
                  <TextField label="Unidad" value={r.unidad} onChange={setRow(i, 'unidad')} list="unidades" autoComplete="off" error={errors[`${r.id}-unidad`]} />
                  <TextField label="Precio (€)" value={r.precio} onChange={setRow(i, 'precio')} inputMode="decimal" placeholder="0,00" error={errors[`${r.id}-precio`]} />
                </div>
                <div className="line-total">Importe: <strong>{q.ok && p.ok ? formatCents(lineTotalCents(q.value, p.value)) : '—'}</strong></div>
              </div>
            );
          })}
          {errors.partidas && <div className="alert error" role="alert">{errors.partidas}</div>}
          <button type="button" className="btn secondary block" onClick={add}><IconPlus />Añadir partida</button>
          <p className="muted small">Para un descuento, añade una partida con precio negativo (por ejemplo −150).</p>
          </>
        )}

        <h2 className="section-title">Datos del presupuesto</h2>
        <div className="card">
          <div className="grid2">
            <TextField label="Número" value={f.numero} onChange={(v) => { clearError('numero'); update((s) => ({ ...s, numero: v })); }} error={errors.numero} />
            <TextField label="Fecha" type="date" value={f.fecha} onChange={(v) => { clearError('fecha'); update((s) => ({ ...s, fecha: v })); }} error={errors.fecha} />
          </div>
          <div className="grid2">
            {f.modo === 'partidas' && <TextField label="IVA (%)" value={f.iva} onChange={(v) => { clearError('iva'); update((s) => ({ ...s, iva: v })); }} inputMode="decimal" error={errors.iva}
              hint="21 general · 10 reforma de vivienda" />}
            <TextField label="Validez (días)" value={f.validez} onChange={(v) => { clearError('validezDias'); update((s) => ({ ...s, validez: v })); }} inputMode="numeric" error={errors.validezDias} />
          </div>
          <TextArea label={f.modo === 'pdf' ? 'Observaciones (opcional)' : 'Condiciones'} rows={f.modo === 'pdf' ? 3 : 6} value={f.condiciones} onChange={(v) => update((s) => ({ ...s, condiciones: v }))} />
          {errors.condiciones && <span className="error">{errors.condiciones}</span>}
        </div>

        {f.modo === 'partidas' && <div className="card">
          <dl className="totals" style={{ padding: 0 }}>
            <dt>Base imponible</dt><dd>{formatCents(totals.baseCents)}</dd>
            <dt>IVA</dt><dd>{formatCents(totals.ivaCents)}</dd>
          </dl>
        </div>}
        <ErrorBox message={msg} />
        <div className="sticky-total">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="lbl">Total con IVA</span>
            <span className="amt" data-testid="editor-total">{formatCents(totals.totalCents)}</span>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </div>
        {id && <Link to={`/p/${id}`} className="btn secondary block" onClick={() => localStorage.removeItem(DRAFT_KEY(id))}>Cancelar</Link>}
      </form>
    </Screen>
  );
}
