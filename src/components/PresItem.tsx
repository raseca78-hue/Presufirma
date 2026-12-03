import { Link } from 'react-router-dom';
import { formatDayShort } from '../lib/dates';
import { formatCents } from '../lib/money';
import { totalOf } from '../lib/view';
import type { Presupuesto } from '../lib/types';
import { StatusBadge } from './StatusBadge';

export function PresItem({ p }: { p: Presupuesto }) {
  return (
    <Link to={`/p/${p.id}`} className="card-link" data-testid="pres-item">
      <div className="card pres-item">
        <div className="top">
          <span className="num">Nº {p.numero} · {formatDayShort(p.fecha)}</span>
          <StatusBadge estado={p.estado} />
        </div>
        <div className="top">
          <span className="name">{p.cliente.nombre || 'Sin cliente'}</span>
          <strong className="total">{formatCents(totalOf(p))}</strong>
        </div>
        <span className="muted small">{p.obra.titulo || 'Sin descripción'}</span>
      </div>
    </Link>
  );
}
