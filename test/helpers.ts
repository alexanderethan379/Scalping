import { loadBenchmarks, loadConfig } from '../src/core/config.ts';
import type { Config } from '../src/core/types.ts';

export const config = loadConfig();
export const catalogue = loadBenchmarks().items;
/** Same day as the starting benchmarks, so nothing is stale unless a test says so. */
export const TODAY = new Date('2026-12-16T12:00:00Z');

export function withConfig(change: (c: Config) => void): Config {
  const copy = structuredClone(config);
  change(copy);
  return copy;
}
