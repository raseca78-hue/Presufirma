import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db } from '../db/db';
import { Loading, Screen } from '../components/Layout';
import { PresItem } from '../components/PresItem';
import { IconPlus } from '../components/icons';
import { ESTADO_LABEL, type Estado } from '../lib/types';

const FILTERS: (Estado | 'todos')[] = ['todos', 'borrador', 'enviado', 'firmado', 'rechazado'];

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function List() {
  const [params, setParams] = useSearchParams();
  const estado = (FILTERS as string[]).includes(params.get('estado') ?? '') ? (params.get('estado') as Estado) : 'todos';
  const [q, setQ] = useState('');
  const all = useLiveQuery(() => db.presupuestos.orderBy('updatedAt').reverse().toArray());

  const shown = (all ?? []).filter((p) => {
    if (estado !== 'todos' && p.estado !== estado) return false;
    if (!q.trim()) return true;
    return norm(`${p.numero} ${p.cliente.nombre} ${p.obra.titulo} ${p.obra.direccion}`).includes(norm(q.trim()));
  });

  return (
    <Screen title="Presupuestos" action={<Link to="/nuevo" className="icon-btn" aria-label="Nuevo presupuesto"><IconPlus /></Link>}>
      <input className="search" type="search" placeholder="Buscar por cliente, obra o número" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
      <div className="filters" role="group" aria-label="Filtrar por estado">
        {FILTERS.map((f) => (
          <button key={f} type="button" aria-pressed={estado === f} onClick={() => setParams(f === 'todos' ? {} : { estado: f }, { replace: true })}>
            {f === 'todos' ? 'Todos' : ESTADO_LABEL[f]}
          </button>
        ))}
      </div>
      {!all ? <Loading /> : shown.length === 0 ? (
        <div className="empty">
          <p>{all.length === 0 ? 'Aún no tienes presupuestos.' : 'No hay presupuestos que coincidan.'}</p>
          {all.length === 0 && <Link to="/nuevo" className="btn primary">Crear el primero</Link>}
        </div>
      ) : (
        <div className="list">{shown.map((p) => <PresItem key={p.id} p={p} />)}</div>
      )}
    </Screen>
  );
}
