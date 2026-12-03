const TZ = 'Europe/Madrid';

const dateFmt = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('es-ES', {
  timeZone: TZ,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const shortFmt = new Intl.DateTimeFormat('es-ES', {
  timeZone: TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatDate = (iso: string) => dateFmt.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTimeFmt.format(new Date(iso)).replace(',', ' a las');
export const formatShort = (iso: string) => shortFmt.format(new Date(iso));

/** Hora local de Madrid de un ISO → valor para <input type="datetime-local"> ("2026-11-28T17:00"). */
export function isoToLocalInput(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/** Valor de <input type="datetime-local"> interpretado como hora de Madrid → ISO UTC. */
export function localInputToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  // Primera aproximación tratando la hora como UTC y corrigiendo con el desfase de Madrid en ese instante.
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const offset = madridOffsetMinutes(guess);
  let utc = guess - offset * 60_000;
  // Segunda pasada por si el cambio de hora cae entre medias.
  const offset2 = madridOffsetMinutes(utc);
  if (offset2 !== offset) utc = guess - offset2 * 60_000;
  return new Date(utc).toISOString();
}

function madridOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return Math.round((asUtc - utcMs) / 60_000);
}

/** Fecha de hoy en Madrid, AAAA-MM-DD. */
export function todayMadrid(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function isDateOnly(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Suma días de calendario a una fecha AAAA-MM-DD. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const dateOnlyFmt = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const dateOnlyShort = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });

/** "3 de diciembre de 2026" a partir de AAAA-MM-DD. */
export const formatDay = (date: string) => dateOnlyFmt.format(new Date(`${date}T00:00:00Z`));
/** "03/12/2026" a partir de AAAA-MM-DD. */
export const formatDayShort = (date: string) => dateOnlyShort.format(new Date(`${date}T00:00:00Z`));

/** Último día de validez (incluido): fecha + días de validez. */
export function validUntil(fecha: string, validezDias: number): string {
  return addDays(fecha, validezDias);
}

/** true si hoy (Madrid) ya ha pasado el último día de validez. */
export function isExpired(fecha: string, validezDias: number, now = new Date()): boolean {
  return todayMadrid(now) > validUntil(fecha, validezDias);
}
