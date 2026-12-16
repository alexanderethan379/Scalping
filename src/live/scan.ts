/**
 * Live eBay scan. Reads the page's stored data, searches eBay UK, and writes a plan of database writes.
 *
 *   node src/live/scan.ts --out <dir> [--listings <file>]... [--meta <file>] [--settings <file>]
 *
 * --listings, --meta and --settings are database list files (one JSON object per line) for the
 * page's listings, meta and settings collections. Keys come from EBAY_CLIENT_ID and EBAY_CLIENT_SECRET.
 * It never buys, bids or contacts sellers: it only reads search results.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadBenchmarks, loadConfig, CONFIG_DIR } from '../core/config.ts';
import type { Benchmark, Config, Listing } from '../core/types.ts';
import { mergeDefaults } from '../web/model.ts';
import { getAppToken, searchItems, toListing, type Fetch, type Search } from './ebay.ts';
import { buildPlan, parseDbList, type ExistingDoc } from './plan.ts';

function args(argv: string[]) {
  const out: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) (out[a.slice(2)] ??= []).push(argv[++i] ?? '');
  }
  return out;
}

/** Local runs can keep keys in .env; the cloud job gets them as environment variables. */
function loadDotEnv() {
  const p = resolve(CONFIG_DIR, '../.env');
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '');
  }
}

const readDocs = (files: string[] = []) => files.flatMap((f) => parseDbList(readFileSync(f, 'utf8')));

export async function runScan(opts: {
  clientId: string;
  clientSecret: string;
  fetch: Fetch;
  existing: ExistingDoc[];
  settings: ExistingDoc[];
  meta: ExistingDoc[];
  now?: Date;
}) {
  const now = opts.now ?? new Date();
  const savedConfig = opts.settings.find((d) => d.id === 'config')?.data.config;
  const savedBench = opts.settings.find((d) => d.id === 'benchmarks')?.data.items as Benchmark[] | undefined;
  const config = mergeDefaults(loadConfig(), savedConfig) as Config;
  const benchmarks = savedBench ?? loadBenchmarks().items;
  const { searches, limitPerSearch } = JSON.parse(readFileSync(resolve(CONFIG_DIR, 'searches.json'), 'utf8')) as {
    searches: Search[];
    limitPerSearch: number;
  };

  const token = await getAppToken(opts.clientId, opts.clientSecret, opts.fetch);
  const scanned: Listing[] = [];
  const errors: string[] = [];
  for (const s of searches) {
    try {
      const items = await searchItems(token, s, limitPerSearch, opts.fetch);
      for (const item of items) {
        const l = toListing(item);
        if (l) scanned.push(l);
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  const plan = buildPlan(opts.existing, scanned, benchmarks, config, now, errors);
  const metaDoc = opts.meta.find((d) => d.id === 'scan');
  plan.sets.push({
    path: 'meta/scan',
    body: { ...plan.summary, searches: searches.map((s) => s.q) },
    ...(metaDoc ? { ifVersion: metaDoc.version } : {}),
  });
  return plan;
}

async function main() {
  loadDotEnv();
  const a = args(process.argv.slice(2));
  const outDir = resolve(a.out?.[0] ?? 'scan-out');
  const clientId = process.env.EBAY_CLIENT_ID?.trim();
  const clientSecret = process.env.EBAY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    console.error('Missing EBAY_CLIENT_ID or EBAY_CLIENT_SECRET. Add them to the cloud environment (or .env when running locally).');
    process.exit(2);
  }
  const plan = await runScan({
    clientId,
    clientSecret,
    fetch: globalThis.fetch as unknown as Fetch,
    existing: readDocs(a.listings),
    settings: readDocs(a.settings),
    meta: readDocs(a.meta),
  });

  // One file per document, plus plan.json listing the writes in batches of at most 50.
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(resolve(outDir, 'docs'), { recursive: true });
  const setBatches: { path: string; file_path: string; ifVersion?: number; op: 'set' }[][] = [];
  plan.sets.forEach((s, i) => {
    const file = resolve(outDir, 'docs', `${i}.json`);
    writeFileSync(file, JSON.stringify(s.body));
    const entry = { op: 'set' as const, path: s.path, file_path: file, ...(s.ifVersion ? { ifVersion: s.ifVersion } : {}) };
    if (i % 50 === 0) setBatches.push([]);
    setBatches[setBatches.length - 1]!.push(entry);
  });
  const deleteBatches: { op: 'delete'; path: string; ifVersion: number }[][] = [];
  plan.deletes.forEach((d, i) => {
    if (i % 50 === 0) deleteBatches.push([]);
    deleteBatches[deleteBatches.length - 1]!.push({ op: 'delete', ...d });
  });
  writeFileSync(resolve(outDir, 'plan.json'), JSON.stringify({ setBatches, deleteBatches, summary: plan.summary, newDeals: plan.newDeals }, null, 2));

  const s = plan.summary;
  console.log(`Scan at ${s.runAt}: ${s.found} results, ${s.stored} kept, ${s.deals} deals.`);
  console.log(`Writes: ${s.added} new, ${s.changed} changed, ${s.removed} removed, plus meta/scan.`);
  if (plan.newDeals.length) {
    console.log('New deals:');
    for (const d of plan.newDeals) console.log(`  £${d.ebayProfit.toFixed(2)} profit  ${d.title}${d.isAuction ? ' (auction)' : ''}`);
  }
  for (const e of s.errors) console.error(`Search error: ${e}`);
  console.log(`Plan: ${resolve(outDir, 'plan.json')}`);
  if (s.errors.length && s.found === 0) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
}
