import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useParams } from 'react-router-dom';
import { db } from '../db/db';
import { getSettings, RepoError, signInPerson } from '../db/repo';
import { Loading, NotFound, Screen } from '../components/Layout';
import { PresupuestoView } from '../components/PresupuestoView';
import { PdfSlot } from '../components/PdfSlot';
import { useArchivo } from '../components/useArchivo';
import type { Presupuesto, Settings } from '../lib/types';
import { SignForm } from '../components/SignForm';
import { formatDay, isExpired, validUntil } from '../lib/dates';
import { formatCents, snapshotTotals } from '../lib/money';
import { buildSnapshot, empresaFrom, textoAceptacion, validatePresupuesto } from '../lib/presupuesto';

/** El cliente firma en el móvil de la empresa, delante de ella. */
export default function SignHere() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const data = useLiveQuery(async () => ({ p: (await db.presupuestos.get(id)) ?? null, settings: await getSettings(db) }), [id]);
  if (!data) return <Screen title="Firmar" back={`/p/${id}`}><Loading /></Screen>;
  if (!data.p) return <NotFound what="Este presupuesto" back="/presupuestos" />;
  return <SignHereInner p={data.p} settings={data.settings} onDone={() => navigate(`/p/${id}?respuesta=firma`, { replace: true })} />;
}

function SignHereInner({ p, settings, onDone }: { p: Presupuesto; settings: Settings; onDone: () => void }) {
  const id = p.id;
  const archivo = useArchivo(p.pdf);
  if (p.estado === 'firmado') return <Screen title="Firmar" back={`/p/${id}`}><div className="alert ok">Este presupuesto ya está firmado.</div></Screen>;
  const errs = Object.values(validatePresupuesto(p));
  if (errs.length) return <Screen title="Firmar" back={`/p/${id}`}><div className="alert error">Antes de firmar, completa el presupuesto: {errs[0]}</div></Screen>;

  const s = buildSnapshot(p, empresaFrom(settings));
  const total = formatCents(snapshotTotals(s).totalCents);
  const empresa = s.empresa.nombreComercial || 'la empresa';

  return (
    <Screen title="Firmar en persona" back={`/p/${id}`}>
      {p.estado === 'enviado' && <div className="alert warn">Ya enviaste un enlace a este cliente. Si firma aquí, ese enlace dejará de valer.</div>}
      {isExpired(s.fecha, s.validezDias) && <div className="alert warn">Ojo: la validez terminó el {formatDay(validUntil(s.fecha, s.validezDias))}.</div>}
      <p className="muted">Deja el móvil al cliente para que revise el presupuesto y firme abajo.</p>
      <PresupuestoView s={s} pdfSlot={s.pdf && <PdfSlot bytes={archivo.bytes} error={archivo.error} paginas={s.pdf.paginas} open />} />
      {p.pdf && !archivo.bytes ? null : <SignForm
        initial={{ nombre: s.cliente.nombre, dni: s.cliente.nif }}
        aceptacion={textoAceptacion(s, total)}
        empresa={empresa}
        submitLabel="Firmar y aceptar"
        onSign={async (firmante, png) => {
          try {
            await signInPerson(db, id, { firmante, firmaPng: png, dispositivo: navigator.userAgent, consentimiento: true });
            onDone();
            return null;
          } catch (e) {
            return e instanceof RepoError ? e.message : 'No se ha podido guardar la firma.';
          }
        }}
      />}
    </Screen>
  );
}
