import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../db/db';
import { importReturn, RepoError } from '../db/repo';
import { Screen } from '../components/Layout';
import { ErrorBox } from '../components/Fields';
import { strokesToPng } from '../lib/signature-png';
import { readReturnLink, RemoteError } from '../lib/remote';

/** La empresa abre el enlace que le devolvió el cliente: se comprueba y se guarda. */
export default function Receive() {
  const [search] = useSearchParams();
  const d = search.get('d') ?? '';
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [noEnvio, setNoEnvio] = useState(false);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const ret = await readReturnLink(d);
        let png: string | null = null;
        if (ret.tipo === 'firma') {
          png = strokesToPng(ret.strokes);
          if (!png) throw new RemoteError('La firma recibida está vacía o es demasiado corta.');
        }
        const r = await importReturn(db, ret, png);
        navigate(`/p/${r.id}?respuesta=${r.tipo}`, { replace: true });
      } catch (e) {
        if (e instanceof RepoError && e.message === 'NO_ENVIO') setNoEnvio(true);
        else setError(e instanceof RepoError || e instanceof RemoteError ? e.message : 'No se ha podido guardar la respuesta.');
      }
    })();
  }, [d, navigate]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
    } catch {
      setError('No se ha podido copiar el enlace.');
    }
  };

  if (noEnvio) {
    return (
      <Screen title="Respuesta del cliente">
        <div className="alert warn">
          No encuentro aquí el presupuesto que enviaste. Suele pasar cuando el enlace se abre en Safari y usas PresuFirma desde el icono de la
          pantalla de inicio (son almacenes distintos).
        </div>
        <div className="card">
          <strong>Qué hacer</strong>
          <ol className="small" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
            <li>Pulsa «Copiar enlace».</li>
            <li>Abre PresuFirma desde el icono con el que enviaste el presupuesto.</li>
            <li>En Inicio, pégalo en «Recibir firma».</li>
          </ol>
        </div>
        <button type="button" className="btn primary block" onClick={copy}>{copied ? 'Enlace copiado' : 'Copiar enlace'}</button>
        <p className="muted small">Si cambiaste el presupuesto o anulaste el envío después de mandarlo, esta respuesta ya no vale: envía el enlace nuevo.</p>
      </Screen>
    );
  }

  return (
    <Screen title="Respuesta del cliente">
      {error ? (
        <>
          <ErrorBox message={error} />
          <Link to="/" className="btn secondary block">Ir al inicio</Link>
        </>
      ) : (
        <p className="muted" role="status">Comprobando y guardando…</p>
      )}
    </Screen>
  );
}
