import { useRef, useState, type FormEvent } from 'react';
import { ErrorBox, TextField } from './Fields';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';
import { checkFirmanteDni } from '../lib/presupuesto';
import type { Firmante } from '../lib/types';
import type { Point } from '../lib/signature';

/**
 * Datos de quien firma, texto de aceptación, casilla y lienzo de firma.
 * `onSign` devuelve un mensaje de error o null si ha ido bien.
 */
export function SignForm({
  initial, aceptacion, empresa, submitLabel, onSign,
}: {
  initial: Firmante;
  aceptacion: string;
  empresa: string;
  submitLabel: string;
  onSign: (f: Firmante, png: string, strokes: Point[][]) => Promise<string | null>;
}) {
  const pad = useRef<SignaturePadHandle>(null);
  const [f, setF] = useState<Firmante>(initial);
  const [valid, setValid] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ nombre?: string; dni?: string }>({});
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const errs = { nombre: f.nombre.trim() ? undefined : 'Escriba su nombre.', dni: checkFirmanteDni(f.dni) };
    setErrors(errs);
    if (errs.nombre || errs.dni) return setError('Revise los datos marcados.');
    const png = pad.current?.toPng();
    if (!png) return setError('La firma está vacía o es demasiado corta.');
    if (!consent) return setError('Debe marcar la casilla de aceptación para firmar.');
    setBusy(true);
    setError(null);
    const err = await onSign(f, png, pad.current?.strokes() ?? []);
    if (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>Aceptación y firma</h2>
      <div className="grid2">
        <TextField label="Nombre de quien firma" value={f.nombre} onChange={(v) => { setF({ ...f, nombre: v }); setErrors((e) => ({ ...e, nombre: undefined })); }} error={errors.nombre} autoComplete="name" />
        <TextField label="DNI / NIE" value={f.dni} onChange={(v) => { setF({ ...f, dni: v }); setErrors((e) => ({ ...e, dni: undefined })); }} error={errors.dni} autoCapitalize="characters" />
      </div>
      <p className="accept-text">{aceptacion}</p>
      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>He leído el presupuesto y lo acepto. Autorizo a {empresa} a tratar mis datos para gestionar el presupuesto y la obra.</span>
      </label>
      <SignaturePad ref={pad} label="Firma" onChange={setValid} />
      <ErrorBox message={error} />
      <button type="submit" className="btn primary block" disabled={!valid || !consent || busy}>
        {busy ? 'Guardando…' : submitLabel}
      </button>
    </form>
  );
}
