import { ESTADO_LABEL, type Estado } from '../lib/types';

export function StatusBadge({ estado }: { estado: Estado }) {
  return <span className={`badge ${estado}`}>{ESTADO_LABEL[estado]}</span>;
}
