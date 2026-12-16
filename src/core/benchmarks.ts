import type { Benchmark } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface BenchmarkAge {
  ageDays: number | null;
  stale: boolean;
  warning?: string;
}

/** Whole days since lastUpdated. Over maxAgeDays, or no date at all, is stale. */
export function benchmarkAge(b: Pick<Benchmark, 'lastUpdated' | 'label'>, now: Date, maxAgeDays: number): BenchmarkAge {
  if (!b.lastUpdated) {
    return { ageDays: null, stale: true, warning: `${b.label}: benchmark has no "last updated" date` };
  }
  const updated = new Date(`${b.lastUpdated}T00:00:00Z`);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const ageDays = Math.floor((today - updated.getTime()) / DAY_MS);
  if (ageDays > maxAgeDays) {
    return { ageDays, stale: true, warning: `${b.label}: benchmark is ${ageDays} days old (last updated ${b.lastUpdated})` };
  }
  return { ageDays, stale: false };
}

export function staleBenchmarks(items: readonly Benchmark[], now: Date, maxAgeDays: number): string[] {
  return items
    .filter((b) => b.price !== null)
    .map((b) => benchmarkAge(b, now, maxAgeDays).warning)
    .filter((w): w is string => Boolean(w));
}
