import { fileURLToPath } from 'node:url';
import { loadBenchmarks, loadConfig } from '../src/core/config.ts';
import type { Config } from '../src/core/types.ts';

export const config = loadConfig();
/** A fixed catalogue, so tests don't move when config/benchmarks.json prices are updated. */
export const catalogue = loadBenchmarks(fileURLToPath(new URL('./fixtures/benchmarks.json', import.meta.url))).items;
/** Same day as the starting benchmarks, so nothing is stale unless a test says so. */
export const TODAY = new Date('2026-12-16T12:00:00Z');

export function withConfig(change: (c: Config) => void): Config {
  const copy = structuredClone(config);
  change(copy);
  return copy;
}
