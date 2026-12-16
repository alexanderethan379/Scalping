/** The line above the deals list that says where the listings came from and how fresh they are. */
export interface ScanMeta {
  runAt?: string;
  found?: number;
  errors?: string[];
}

const STALE_HOURS = 3;

function when(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' });
}

export function sourceLine(
  listings: { mock?: boolean; fetchedAt?: string }[],
  scan: ScanMeta | undefined,
  now: Date,
): string | undefined {
  const anyMock = listings.some((l) => l.mock);
  if (listings.length === 0) return scan?.runAt ? `No matching eBay listings on the last check, ${when(scan.runAt)}.` : undefined;
  if (scan?.runAt && !anyMock) {
    const parts = [`Live eBay listings, last checked ${when(scan.runAt)}`];
    const errors = scan.errors?.length ?? 0;
    if (errors > 0) parts.push(`${errors} ${errors === 1 ? 'search' : 'searches'} failed on the last check`);
    const hours = (now.getTime() - new Date(scan.runAt).getTime()) / 3_600_000;
    if (hours > STALE_HOURS) parts.push(`No check for over ${Math.floor(hours)} hours, so some listings may have sold`);
    return parts.join('. ') + '.';
  }
  const lastFetch = listings.map((l) => l.fetchedAt).filter((x): x is string => !!x).sort().pop();
  return `${anyMock ? 'Mock eBay listings for testing, not live' : 'Live eBay listings'}${lastFetch ? `, updated ${when(lastFetch)}` : ''}.`;
}
