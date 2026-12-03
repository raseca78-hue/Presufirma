import type { ReactNode } from 'react';
import { formatDay, validUntil } from '../lib/dates';
import { computeTotals, formatCents, formatPct, formatQty, lineTotalCents } from '../lib/money';
import type { Snapshot } from '../lib/types';

/** El presupuesto tal como lo ve el cliente. */
export function PresupuestoView({ s, pdfSlot }: { s: Snapshot; pdfSlot?: ReactNode }) {
  const t = s.pdf ? { baseCents: 0, ivaCents: 0, totalCents: s.pdf.totalCents } : computeTotals(s.partidas, s.ivaPct);
  const e = s.empresa;
  const c = s.cliente;
  return (
    <article className="doc" aria-label={`Presupuesto ${s.numero}`}>
      <header className="doc-head">
        <div>
          <div className="emp">{e.nombreComercial || 'Tu empresa'}</div>
          <div className="emp-sub">
            {[e.titular !== e.nombreComercial ? e.titular : '', e.nif && `NIF ${e.nif}`].filter(Boolean).join(' · ')}
            {(e.direccion || e.localidad) && <><br />{[e.direccion, e.localidad].filter(Boolean).join(', ')}</>}
            {(e.telefono || e.email) && <><br />{[e.telefono, e.email].filter(Boolean).join(' · ')}</>}
          </div>
        </div>
        <div className="meta">
          <span><b>Presupuesto</b> nº {s.numero}</span>
          <span>{formatDay(s.fecha)}</span>
          <span>Válido hasta el {formatDay(validUntil(s.fecha, s.validezDias))}</span>
        </div>
      </header>
      <section className="doc-sec">
        <h3>Cliente</h3>
        <strong>{c.nombre}</strong>
        {[c.nif && `NIF ${c.nif}`, c.direccion, [c.telefono, c.email].filter(Boolean).join(' · ')].filter(Boolean).map((l) => <span key={l} className="sub">{l}</span>)}
      </section>
      <section className="doc-sec">
        <h3>Obra</h3>
        <strong>{s.obra.titulo}</strong>
        {s.obra.direccion && <span className="sub">{s.obra.direccion}</span>}
      </section>
      {s.pdf ? (
        <>
          <section className="doc-sec">
            <h3>Presupuesto en PDF</h3>
            <div className="doc-file">
              <span className="ico">PDF</span>
              <span className="meta"><strong>{s.pdf.nombre}</strong><span className="sub">{s.pdf.paginas} {s.pdf.paginas === 1 ? 'página' : 'páginas'}</span></span>
            </div>
            {pdfSlot}
          </section>
          <dl className="totals">
            <dt className="grand">Total (IVA incluido)</dt><dd className="grand" data-testid="total">{formatCents(t.totalCents)}</dd>
          </dl>
        </>
      ) : (<>
      <ul className="lines" aria-label="Partidas">
        {s.partidas.map((p, i) => (
          <li key={i}>
            <span className="c">{i + 1}. {p.concepto}</span>
            <span className="d">{formatQty(p.cantidadMilli)} {p.unidad} × {formatCents(p.precioCents)}</span>
            <span className="i">{formatCents(lineTotalCents(p.cantidadMilli, p.precioCents))}</span>
          </li>
        ))}
      </ul>
      <dl className="totals">
        <dt>Base imponible</dt><dd>{formatCents(t.baseCents)}</dd>
        <dt>IVA{s.ivaPct ? ` (${formatPct(s.ivaPct)})` : ''}</dt><dd>{formatCents(t.ivaCents)}</dd>
        <dt className="grand">Total</dt><dd className="grand" data-testid="total">{formatCents(t.totalCents)}</dd>
      </dl>
      </>)}
      {s.condiciones && (
        <section className="doc-sec" style={{ borderBottom: 'none', borderTop: '1px solid var(--line)' }}>
          <h3>{s.pdf ? 'Observaciones' : 'Condiciones'}</h3>
          <p className="conds">{s.condiciones}</p>
        </section>
      )}
    </article>
  );
}
