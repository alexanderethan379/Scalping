/**
 * Rough benchmark prices from what used items are listed for on eBay UK right now.
 *
 *   node src/live/estimate.ts [--write] [--blank-only] [--only <id>]...
 *
 * For each benchmark item it asks eBay for used Buy It Now listings, keeps only titles that match that exact
 * item (same rules as the scan), and takes the median of price plus postage. Asking prices sit above what
 * things sell for, so the median is multiplied by 0.9 and rounded to £5. Asks under 60% or over twice the
 * first median are dropped as fakes or faulty. With fewer than 5 clean matches it searches again with the
 * memory size added, then accepts 3 matches, then prices it from a similar card (PEERS); those last two are
 * marked low confidence. eBay's sold-price data (Marketplace Insights) needs separate approval, so asks are used instead.
 * --blank-only estimates only items with no price. --write saves to config/benchmarks.json; otherwise it prints.
 * Check sold listings by hand for anything you plan to buy: this is a starting point, not a sold price.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONFIG_DIR, loadBenchmarks } from '../core/config.ts';
import { matchTitle } from '../core/match/index.ts';
import type { Benchmark, BenchmarkFile } from '../core/types.ts';
import { getAppToken, searchItems, toListing, type Fetch } from './ebay.ts';
import { queryFor } from './searches.ts';

export const ASK_TO_SOLD = 0.9;
export const MIN_SAMPLES = 5;

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  return s[lo]! + (s[Math.min(lo + 1, s.length - 1)]! - s[lo]!) * (pos - lo);
}

export interface Estimate {
  id: string;
  label: string;
  samples: number;
  medianAsk?: number;
  lowerQuartileAsk?: number;
  price: number | null;
  /** How the price was found, saved as the benchmark's basis. */
  basis?: string;
  /** Set when the price rests on few listings or on new-item prices: check it first. */
  lowConfidence?: boolean;
}

export const LOW_MIN_SAMPLES = 3;

/**
 * For cards too scarce on eBay UK to price from their own listings: a priced card of similar speed and the
 * ratio between their used values. Also used to reject a 3-listing median that is far off its peer.
 */
export const PEERS: Readonly<Record<string, { peer: string; factor: number }>> = {
  'rtx-2060-12gb': { peer: 'rtx-2060-super-8gb', factor: 1.0 },
  'rtx-3060-8gb': { peer: 'rtx-3060-12gb', factor: 0.85 },
  'rtx-3080-12gb': { peer: 'rtx-3080-10gb', factor: 1.12 },
  'rtx-5060-ti-16gb': { peer: 'rtx-5060-ti-8gb', factor: 1.3 },
  'rx-6650-xt-8gb': { peer: 'rx-6600-xt-8gb', factor: 1.05 },
  'rx-6700-10gb': { peer: 'rx-6700-xt-12gb', factor: 0.85 },
  'rx-6950-xt-16gb': { peer: 'rx-6900-xt-16gb', factor: 1.1 },
  'rx-7600-8gb': { peer: 'rx-7600-xt-16gb', factor: 0.8 },
  'rx-7700-xt-12gb': { peer: 'rx-6700-xt-12gb', factor: 1.15 },
  'rx-7800-xt-16gb': { peer: 'rx-6800-xt-16gb', factor: 1.05 },
  'rx-7900-gre-16gb': { peer: 'rx-6800-xt-16gb', factor: 1.15 },
  'rx-7900-xt-20gb': { peer: 'rx-7900-xtx-24gb', factor: 0.7 },
  'rx-9060-xt-8gb': { peer: 'rx-9060-xt-16gb', factor: 0.75 },
  'rx-9070-16gb': { peer: 'rx-9070-xt-16gb', factor: 0.88 },
};
/** A low-confidence median more than this far from its peer estimate is replaced by the peer estimate. */
export const PEER_TOLERANCE = 0.25;

const round5 = (n: number) => Math.round(n / 5) * 5;

type Condition = 'USED';
interface Tier {
  queries: (b: Benchmark) => string[];
  condition: Condition;
  min: number;
  factor: number;
  low: boolean;
  basis: (n: number) => string;
}

/** "rtx 3060" plus "rtx 3060 8gb": the second finds the rarer size the first buries. */
function withSize(b: Benchmark): string[] {
  const { q } = queryFor(b);
  const size = b.kind === 'gpu' ? `${b.vramGb}gb` : `${b.sticks}x${b.totalGb / b.sticks}gb`;
  return [q, `${q} ${size}`];
}

const TIERS: Tier[] = [
  { queries: (b) => [queryFor(b).q], condition: 'USED', min: MIN_SAMPLES, factor: ASK_TO_SOLD, low: false,
    basis: (n) => `estimate: median of ${n} used eBay Buy It Now asks x ${ASK_TO_SOLD}` },
  { queries: withSize, condition: 'USED', min: MIN_SAMPLES, factor: ASK_TO_SOLD, low: false,
    basis: (n) => `estimate: median of ${n} used eBay Buy It Now asks x ${ASK_TO_SOLD}` },
  { queries: withSize, condition: 'USED', min: LOW_MIN_SAMPLES, factor: ASK_TO_SOLD, low: true,
    basis: (n) => `low confidence: only ${n} used eBay Buy It Now asks, median x ${ASK_TO_SOLD}` },
];

/**
 * Estimates for each item, trying looser sources in turn: used asks for the model, then with the memory size
 * added to the search, then as few as 3 used asks, then a peer card's price (see PEERS). The last two are
 * marked low confidence. Searches are cached, so items that share one cost a single call.
 */
export async function estimate(
  items: readonly Benchmark[],
  token: string,
  fetch: Fetch,
  /** Only estimate these ids; the rest of items is still used for matching. */
  only?: ReadonlySet<string>,
): Promise<Estimate[]> {
  const cache = new Map<string, { key: string; id?: string; total: number }[]>();
  const results = async (q: string, categoryId: string, condition: Condition) => {
    const key = `${categoryId}|${q}|${condition}`;
    if (!cache.has(key)) {
      const found = await searchItems(token, { q, categoryId, minPrice: 10, maxPrice: 8000 }, 200, fetch, {
        buyingOptions: ['FIXED_PRICE'],
        sort: 'bestMatch',
        conditions: [condition],
      });
      cache.set(
        key,
        found
          .map(toListing)
          .filter((l) => l !== undefined)
          .map((l) => {
            const m = matchTitle(l.title, items);
            return { key: l.id ?? l.title, ...(m.status === 'matched' ? { id: m.benchmark.id } : {}), total: Math.round((l.price + l.postage) * 100) / 100 };
          }),
      );
    }
    return cache.get(key)!;
  };

  const out: Estimate[] = [];
  for (const b of items) {
    if (only && !only.has(b.id)) continue;
    const { categoryId } = queryFor(b);
    let best: Estimate = { id: b.id, label: b.label, samples: 0, price: null };
    for (const tier of TIERS) {
      // Pool the tier's searches, counting each listing once.
      const seen = new Set<string>();
      const totals: number[] = [];
      for (const q of tier.queries(b)) {
        for (const r of await results(q, categoryId, tier.condition)) {
          if (r.id === b.id && !seen.has(r.key)) {
            seen.add(r.key);
            totals.push(r.total);
          }
        }
      }
      if (tier.condition === 'USED') best.samples = Math.max(best.samples, totals.length);
      if (totals.length < tier.min) continue;
      // Drop the cheap tail first: fakes, "read description" faults and parts that slipped past the filters.
      const rough = median(totals);
      const kept = totals.filter((t) => t >= rough * 0.6 && t <= rough * 2);
      if (kept.length < tier.min) continue;
      const med = median(kept);
      best = {
        id: b.id,
        label: b.label,
        samples: kept.length,
        medianAsk: med,
        lowerQuartileAsk: quantile(kept, 0.25),
        price: round5(med * tier.factor),
        basis: tier.basis(kept.length),
        ...(tier.low ? { lowConfidence: true } : {}),
      };
      break;
    }
    out.push(best);
  }

  // Peers: price from a similar card's estimate (this run's, or its saved price), and sanity-check thin medians.
  const priceOf = (id: string) => out.find((e) => e.id === id && !e.lowConfidence)?.price ?? items.find((i) => i.id === id)?.price ?? null;
  for (const e of out) {
    const p = PEERS[e.id];
    if (!p || (e.price !== null && !e.lowConfidence)) continue;
    const peerPrice = priceOf(p.peer);
    if (peerPrice === null) continue;
    const fromPeer = round5(peerPrice * p.factor);
    const peerLabel = items.find((i) => i.id === p.peer)?.label ?? p.peer;
    if (e.price === null || Math.abs(e.price - fromPeer) / fromPeer > PEER_TOLERANCE) {
      const why = e.price === null ? `${e.samples} clean used listing${e.samples === 1 ? '' : 's'} on eBay UK` : `${e.samples} listings gave £${e.price}, too far from its peer`;
      e.price = fromPeer;
      e.lowConfidence = true;
      e.basis = `low confidence: ${why}, so ${peerLabel} £${peerPrice} x ${p.factor}`;
    }
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const write = argv.includes('--write');
  const only = argv.flatMap((a, i) => (a === '--only' ? [argv[i + 1]!] : []));
  const blankOnly = argv.includes('--blank-only');
  const id = process.env.EBAY_CLIENT_ID?.trim();
  const secret = process.env.EBAY_CLIENT_SECRET?.trim();
  if (!id || !secret) {
    console.error('Missing EBAY_CLIENT_ID or EBAY_CLIENT_SECRET.');
    process.exit(2);
  }
  const file = loadBenchmarks();
  const targets = file.items.filter((b) => (only.length === 0 || only.includes(b.id)) && (!blankOnly || b.price === null));
  const f = globalThis.fetch as unknown as Fetch;
  const token = await getAppToken(id, secret, f);
  // Match against the whole catalogue, so a 3080 Ti listing is never counted as a 3080.
  const all = await estimate(file.items, token, f, new Set(targets.map((t) => t.id)));
  const results = all.filter((r) => targets.some((t) => t.id === r.id));
  const today = new Date().toISOString().slice(0, 10);
  for (const r of results) {
    const ask = r.medianAsk !== undefined ? `asks: median £${r.medianAsk.toFixed(0)}, lower quartile £${r.lowerQuartileAsk!.toFixed(0)}` : 'too few matches';
    console.log(`${r.label.padEnd(30)} ${String(r.samples).padStart(3)} matches  ${ask.padEnd(44)} -> ${r.price === null ? 'blank' : `£${r.price}`}${r.lowConfidence ? `  (${r.basis})` : ''}`);
  }
  if (!write) return;
  const byId = new Map(results.map((r) => [r.id, r]));
  const next: BenchmarkFile = {
    ...file,
    items: file.items.map((b) => {
      const r = byId.get(b.id);
      if (!r || r.price === null) return b;
      return { ...b, price: r.price, lastUpdated: today, basis: r.basis! };
    }),
  };
  const path = resolve(CONFIG_DIR, 'benchmarks.json');
  writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Saved ${path}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
}
