export const gbp = (n: number | undefined) =>
  n === undefined || Number.isNaN(n) ? '–' : `${n < 0 ? '−' : ''}£${Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const pct = (n: number | undefined) => (n === undefined ? '–' : `${Math.round(n * 1000) / 10}%`);

/** "45m", "5h", "3d" since an ISO time. */
export function ago(iso: string | undefined, now: Date): string {
  if (!iso) return '–';
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

export function until(iso: string | undefined, now: Date): string {
  if (!iso) return '–';
  const mins = Math.round((new Date(iso).getTime() - now.getTime()) / 60000);
  if (mins <= 0) return 'ended';
  if (mins < 60) return `${mins}m left`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h ${mins % 60}m left`;
  return `${Math.round(hours / 24)}d left`;
}

/** Today's local date as YYYY-MM-DD. */
export function localToday(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const safeUrl = (u: unknown) => (typeof u === 'string' && u.startsWith('https://') ? u : undefined);

export const num = (v: string) => {
  const n = Number(v);
  return v.trim() === '' || Number.isNaN(n) ? undefined : n;
};

/** "18 Dec, 09:14", in the viewer's time zone unless one is given. */
export function when(iso: string | undefined, timeZone?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return '–';
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone });
  const clock = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone });
  return `${day}, ${clock}`;
}
