import type { Benchmark } from '../core/types.ts';
import type { Search } from './ebay.ts';

export const GPU_CATEGORY = '27386';
export const RAM_CATEGORY = '170083';

/** The eBay search words for one benchmark item. Several items can share a search (RTX 3060 8GB and 12GB). */
export function queryFor(b: Benchmark): { q: string; categoryId: string } {
  if (b.kind === 'gpu') {
    const prefix = (b.brand ?? 'nvidia') === 'amd' ? 'rx' : 'rtx';
    return { q: [prefix, b.model, b.variant].filter(Boolean).join(' '), categoryId: GPU_CATEGORY };
  }
  const base = `${b.generation.toLowerCase()} ${b.totalGb}gb`;
  // eBay reads "(a, b)" as a or b.
  return { q: b.formFactor === 'laptop' ? `${base} (sodimm, so-dimm, laptop)` : base, categoryId: RAM_CATEGORY };
}

/**
 * One search per distinct query, built from every benchmark item that has a price. The top of the price
 * range is the dearest benchmark the search covers (anything dearer can't be a deal); the bottom is 20%
 * of the cheapest, which skips boxes, coolers and other parts.
 */
export function searchesFromBenchmarks(items: readonly Benchmark[], extra: readonly Search[] = []): Search[] {
  const groups = new Map<string, { q: string; categoryId: string; prices: number[] }>();
  for (const b of items) {
    if (b.price === null || !(b.price > 0)) continue;
    const { q, categoryId } = queryFor(b);
    const key = `${categoryId}|${q}`;
    const g = groups.get(key) ?? { q, categoryId, prices: [] };
    g.prices.push(b.price);
    groups.set(key, g);
  }
  const out: Search[] = [...groups.values()].map((g) => ({
    q: g.q,
    categoryId: g.categoryId,
    minPrice: Math.max(10, Math.floor(Math.min(...g.prices) * 0.2)),
    maxPrice: Math.ceil(Math.max(...g.prices)),
  }));
  for (const s of extra) if (!out.some((o) => o.q === s.q && o.categoryId === s.categoryId)) out.push(s);
  return out;
}

/**
 * Saved benchmarks (from the page) over the defaults in config/benchmarks.json. Items added to the
 * defaults later still show up, and a saved blank price never hides a default price.
 */
export function mergeBenchmarks(saved: readonly Benchmark[] | undefined, defaults: readonly Benchmark[]): Benchmark[] {
  if (!saved) return [...defaults];
  const byId = new Map(defaults.map((d) => [d.id, d]));
  const out: Benchmark[] = saved.map((s) => {
    const d = byId.get(s.id);
    return s.price === null && d && d.price !== null ? d : s;
  });
  for (const d of defaults) if (!saved.some((s) => s.id === d.id)) out.push(d);
  return out;
}
