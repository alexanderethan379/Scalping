import type { Evaluation } from '../core/evaluate.ts';
import { normalise, productKind } from '../core/match/index.ts';

export type Product = 'all' | 'gpu' | 'ram';
export type Format = 'all' | 'buy_now' | 'auction';
export type SortBy = 'profit' | 'ending' | 'newest';

export const PRODUCTS: { id: Product; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'gpu', label: 'Graphics cards' },
  { id: 'ram', label: 'RAM' },
];

export const FORMATS: { id: Format; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'buy_now', label: 'Buy It Now' },
  { id: 'auction', label: 'Auctions' },
];

export const SORTS: { id: SortBy; label: string }[] = [
  { id: 'profit', label: 'Best profit' },
  { id: 'ending', label: 'Ending soon' },
  { id: 'newest', label: 'Newly listed' },
];

/** What a listing is: its matched benchmark decides, otherwise its title. Bundles and other items are neither. */
export function productOf(e: Evaluation): 'gpu' | 'ram' | 'other' {
  if (e.benchmark) return e.benchmark.kind;
  const kind = productKind(normalise(e.listing.title));
  return kind === 'gpu' || kind === 'ram' ? kind : 'other';
}

export function matchesFilters(e: Evaluation, product: Product, format: Format): boolean {
  if (product !== 'all' && productOf(e) !== product) return false;
  if (format === 'auction' && !e.isAuction) return false;
  if (format === 'buy_now' && e.isAuction) return false;
  return true;
}

const time = (iso: string | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? undefined : t;
};

const byProfit = (a: Evaluation, b: Evaluation) =>
  (b.ebayProfit ?? -Infinity) - (a.ebayProfit ?? -Infinity) || (time(b.listing.listedAt) ?? 0) - (time(a.listing.listedAt) ?? 0);

/** Auctions that have not ended, soonest first. Ended auctions and Buy It Now listings have no time left, so they follow. */
function byEnding(now: Date) {
  const left = (e: Evaluation) => {
    const t = e.isAuction ? time(e.listing.endsAt) : undefined;
    return t !== undefined && t > now.getTime() ? t : undefined;
  };
  return (a: Evaluation, b: Evaluation) => {
    const ta = left(a);
    const tb = left(b);
    if (ta !== undefined && tb !== undefined) return ta - tb || byProfit(a, b);
    if (ta !== undefined) return -1;
    if (tb !== undefined) return 1;
    return byProfit(a, b);
  };
}

const byNewest = (a: Evaluation, b: Evaluation) =>
  (time(b.listing.listedAt) ?? -Infinity) - (time(a.listing.listedAt) ?? -Infinity) || byProfit(a, b);

export function sortListings(rows: Evaluation[], sort: SortBy, now: Date): Evaluation[] {
  const cmp = sort === 'ending' ? byEnding(now) : sort === 'newest' ? byNewest : byProfit;
  return [...rows].sort(cmp);
}
