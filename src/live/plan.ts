import { evaluateListing, type Verdict } from '../core/evaluate.ts';
import type { Benchmark, Config, Listing } from '../core/types.ts';

/** One stored document, as the page's database lists it. */
export interface ExistingDoc {
  id: string;
  version: number;
  data: Record<string, unknown>;
}

export interface SetOp {
  path: string;
  body: Record<string, unknown>;
  ifVersion?: number;
}
export interface DeleteOp {
  path: string;
  ifVersion: number;
}

export interface ScanSummary {
  runAt: string;
  found: number;
  stored: number;
  added: number;
  changed: number;
  removed: number;
  deals: number;
  errors: string[];
  byVerdict: Partial<Record<Verdict, number>>;
}

export interface NewDeal {
  id: string;
  source: string;
  title: string;
  benchmarkLabel: string;
  price: number;
  postage: number;
  salePrice: number;
  ebayProfit: number;
  totalBuyCost: number;
  maxItemPrice: number;
  url?: string;
  isAuction: boolean;
  endsAt?: string;
  bidCount?: number;
}

export interface Plan {
  sets: SetOp[];
  deletes: DeleteOp[];
  summary: ScanSummary;
  /** Deals not alerted yet, best first. */
  newDeals: NewDeal[];
}

/** Verdicts worth keeping on the page. Excluded and untracked listings are dropped. */
const KEEP: Verdict[] = ['deal', 'possible_scam', 'no_deal', 'needs_benchmark', 'check_manually'];

/** Database ids allow letters, digits and _ - . ~ : @ +. eBay ids look like v1|123456789012|0. */
export const docId = (itemId: string) => itemId.replace(/[^A-Za-z0-9_\-.~:@+]/g, '~');

const COMPARED = ['title', 'price', 'postage', 'postageUnknown', 'buyingOption', 'sellerType', 'bidCount', 'endsAt', 'url', 'verdict'] as const;

/**
 * Works out the database writes for one scan: add new listings, update ones whose price, bid or verdict
 * changed, and remove listings eBay no longer returns (and any mock listings). Unchanged listings are not rewritten.
 */
export function buildPlan(
  existing: ExistingDoc[],
  scanned: Listing[],
  benchmarks: Benchmark[],
  config: Config,
  now: Date,
  errors: string[] = [],
): Plan {
  const runAt = now.toISOString();
  const byId = new Map(existing.map((d) => [d.id, d]));
  const seen = new Set<string>();
  const sets: SetOp[] = [];
  const newDeals: Plan['newDeals'] = [];
  const byVerdict: ScanSummary['byVerdict'] = {};
  let added = 0;
  let changed = 0;
  let deals = 0;

  for (const listing of scanned) {
    const e = evaluateListing(listing, benchmarks, config, now);
    if (!KEEP.includes(e.verdict)) continue;
    const id = docId(listing.id ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    byVerdict[e.verdict] = (byVerdict[e.verdict] ?? 0) + 1;
    if (e.verdict === 'deal') deals++;

    const old = byId.get(id);
    const body: Record<string, unknown> = {
      ...listing,
      verdict: e.verdict,
      fetchedAt: (old?.data.fetchedAt as string | undefined) ?? runAt,
      ...(old?.data.alertedAt ? { alertedAt: old.data.alertedAt } : {}),
    };
    if (!old || old.data.mock) {
      sets.push(old ? { path: `listings/${id}`, body, ifVersion: old.version } : { path: `listings/${id}`, body });
      added++;
    } else if (COMPARED.some((k) => JSON.stringify(old.data[k]) !== JSON.stringify(body[k]))) {
      sets.push({ path: `listings/${id}`, body, ifVersion: old.version });
      changed++;
    }
    if (e.verdict === 'deal' && !old?.data.alertedAt) {
      newDeals.push({
        id,
        source: listing.source,
        title: listing.title,
        benchmarkLabel: e.benchmark!.label,
        price: listing.price,
        postage: listing.postage,
        salePrice: e.salePrice!,
        ebayProfit: e.ebayProfit!,
        totalBuyCost: e.totalBuyCost,
        maxItemPrice: e.maxItemPrice!,
        ...(listing.url ? { url: listing.url } : {}),
        isAuction: e.isAuction,
        ...(listing.endsAt ? { endsAt: listing.endsAt } : {}),
        ...(listing.bidCount !== undefined ? { bidCount: listing.bidCount } : {}),
      });
    }
  }

  // If a search failed, keep what is stored rather than delete listings that may still be live.
  const deletes: DeleteOp[] = existing
    .filter((d) => (d.data.mock || errors.length === 0) && !seen.has(d.id))
    .map((d) => ({ path: `listings/${d.id}`, ifVersion: d.version }));

  newDeals.sort((a, b) => b.ebayProfit - a.ebayProfit);
  return {
    sets,
    deletes,
    newDeals,
    summary: { runAt, found: scanned.length, stored: seen.size, added, changed, removed: deletes.length, deals, errors, byVerdict },
  };
}

/**
 * Records that these listings were alerted, so the next run doesn't send them again. Listings already being
 * written get alertedAt added; unchanged ones get a write of their stored data plus alertedAt.
 */
export function markAlerted(plan: Plan, existing: ExistingDoc[], ids: readonly string[], now: Date): void {
  const at = now.toISOString();
  for (const id of ids) {
    const path = `listings/${id}`;
    const op = plan.sets.find((s) => s.path === path);
    if (op) {
      op.body.alertedAt = at;
      continue;
    }
    const old = existing.find((d) => d.id === id);
    if (old) plan.sets.push({ path, body: { ...old.data, alertedAt: at }, ifVersion: old.version });
  }
}

/** Reads a database listing file: one JSON object per line with id, data and version. */
export function parseDbList(text: string): ExistingDoc[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l) as { id?: string; version?: number; data?: Record<string, unknown> })
    .filter((d): d is ExistingDoc => typeof d.id === 'string' && typeof d.version === 'number' && typeof d.data === 'object' && d.data !== null);
}
