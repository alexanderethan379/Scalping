/**
 * Rough benchmark prices from what used items are listed for on eBay UK right now.
 *
 *   node src/live/estimate.ts [--write] [--only <id>]...
 *
 * For each benchmark item it asks eBay for used Buy It Now listings, keeps only titles that match that exact
 * item (same rules as the scan), and takes the median of price plus postage. Asking prices sit above what
 * things sell for, so the median is multiplied by 0.9 and rounded to £5. Items with fewer than 5 clean
 * matches are left blank, and asks under 60% or over twice the first median are dropped as fakes or faulty. --write saves the result to config/benchmarks.json; without it, it only prints.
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
}

/** Estimates for each item. Results of a shared search are reused, so 3060 8GB and 12GB cost one call. */
export async function estimate(items: readonly Benchmark[], token: string, fetch: Fetch): Promise<Estimate[]> {
  const cache = new Map<string, { title: string; total: number }[]>();
  const out: Estimate[] = [];
  for (const b of items) {
    const { q, categoryId } = queryFor(b);
    const key = `${categoryId}|${q}`;
    if (!cache.has(key)) {
      const results = await searchItems(token, { q, categoryId, minPrice: 10, maxPrice: 5000 }, 200, fetch, {
        buyingOptions: ['FIXED_PRICE'],
        sort: 'bestMatch',
        conditions: ['USED'],
      });
      cache.set(
        key,
        results
          .map(toListing)
          .filter((l) => l !== undefined)
          .map((l) => ({ title: l.title, total: Math.round((l.price + l.postage) * 100) / 100 })),
      );
    }
    const totals = cache
      .get(key)!
      .filter((r) => {
        const m = matchTitle(r.title, items);
        return m.status === 'matched' && m.benchmark.id === b.id;
      })
      .map((r) => r.total);
    if (totals.length < MIN_SAMPLES) {
      out.push({ id: b.id, label: b.label, samples: totals.length, price: null });
      continue;
    }
    // Drop the cheap tail first: fakes, "read description" faults and parts that slipped past the filters.
    const rough = median(totals);
    const kept = totals.filter((t) => t >= rough * 0.6 && t <= rough * 2);
    if (kept.length < MIN_SAMPLES) {
      out.push({ id: b.id, label: b.label, samples: kept.length, price: null });
      continue;
    }
    const med = median(kept);
    out.push({ id: b.id, label: b.label, samples: kept.length, medianAsk: med, lowerQuartileAsk: quantile(kept, 0.25), price: Math.round((med * ASK_TO_SOLD) / 5) * 5 });
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const write = argv.includes('--write');
  const only = argv.flatMap((a, i) => (a === '--only' ? [argv[i + 1]!] : []));
  const id = process.env.EBAY_CLIENT_ID?.trim();
  const secret = process.env.EBAY_CLIENT_SECRET?.trim();
  if (!id || !secret) {
    console.error('Missing EBAY_CLIENT_ID or EBAY_CLIENT_SECRET.');
    process.exit(2);
  }
  const file = loadBenchmarks();
  const targets = only.length ? file.items.filter((b) => only.includes(b.id)) : file.items;
  const f = globalThis.fetch as unknown as Fetch;
  const token = await getAppToken(id, secret, f);
  const results = await estimate(targets, token, f);
  const today = new Date().toISOString().slice(0, 10);
  for (const r of results) {
    const ask = r.medianAsk !== undefined ? `asks: median £${r.medianAsk.toFixed(0)}, lower quartile £${r.lowerQuartileAsk!.toFixed(0)}` : 'too few matches';
    console.log(`${r.label.padEnd(30)} ${String(r.samples).padStart(3)} matches  ${ask.padEnd(44)} -> ${r.price === null ? 'blank' : `£${r.price}`}`);
  }
  if (!write) return;
  const byId = new Map(results.map((r) => [r.id, r]));
  const next: BenchmarkFile = {
    ...file,
    items: file.items.map((b) => {
      const r = byId.get(b.id);
      if (!r || r.price === null) return b;
      return { ...b, price: r.price, lastUpdated: today, basis: `estimate: median of ${r.samples} used eBay Buy It Now asks x ${ASK_TO_SOLD}` };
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
