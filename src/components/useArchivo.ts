import { useEffect, useState } from 'react';
import { db } from '../db/db';
import { readArchivo, RepoError } from '../db/repo';
import type { PdfAdjunto } from '../lib/types';

/** Bytes del PDF adjunto guardado en este móvil (comprobados con su huella). */
export function useArchivo(pdf: PdfAdjunto | undefined): { bytes: Uint8Array<ArrayBuffer> | null; error: string | null } {
  const [state, setState] = useState<{ bytes: Uint8Array<ArrayBuffer> | null; error: string | null }>({ bytes: null, error: null });
  const fileId = pdf?.fileId;
  const sha = pdf?.sha256;
  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    readArchivo(db, pdf)
      .then((bytes) => alive && setState({ bytes, error: null }))
      .catch((e) => alive && setState({ bytes: null, error: e instanceof RepoError ? e.message : 'No se ha podido abrir el PDF.' }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId, sha]);
  return state;
}
