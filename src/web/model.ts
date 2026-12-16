import defaultConfigJson from '../../config/config.json' with { type: 'json' };
import defaultBenchJson from '../../config/benchmarks.json' with { type: 'json' };
import type { Benchmark, Config } from '../core/types.ts';

export const DEFAULT_CONFIG = defaultConfigJson as unknown as Config;
export const DEFAULT_BENCHMARKS = defaultBenchJson.items as Benchmark[];

export interface Trade {
  item: string;
  boughtFrom: string;
  boughtAt: string;
  buyCost: number;
  soldAt?: string;
  soldOn?: string;
  salePrice?: number;
  saleFees?: number;
  salePostage?: number;
  notes?: string;
  createdAt: string;
}

export function tradeProfit(t: Trade): number | undefined {
  if (t.salePrice === undefined) return undefined;
  return Math.round((t.salePrice - (t.saleFees ?? 0) - (t.salePostage ?? 0) - t.buyCost) * 100) / 100;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Saved settings over defaults, so a setting added later still has a value. */
export function mergeDefaults<T>(defaults: T, saved: unknown): T {
  if (!isObj(defaults) || !isObj(saved)) return (saved ?? defaults) as T;
  const out: Obj = { ...defaults };
  for (const [k, v] of Object.entries(saved)) out[k] = k in defaults ? mergeDefaults((defaults as Obj)[k], v) : v;
  return out as T;
}
