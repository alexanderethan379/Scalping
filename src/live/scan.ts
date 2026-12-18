/**
 * Live scan. Reads the page's stored data, searches eBay UK (and r/HardwareSwapUK when Reddit keys are set),
 * sends Telegram alerts for new deals (when a bot token is set), and writes a plan of database writes.
 *
 *   node src/live/scan.ts --out <dir> [--listings <file>]... [--meta <file>] [--settings <file>]
 *
 * --listings, --meta and --settings are database list files (one JSON object per line) for the
 * page's listings, meta and settings collections. Keys come from environment variables: EBAY_CLIENT_ID and
 * EBAY_CLIENT_SECRET (required), REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET (optional), TELEGRAM_BOT_TOKEN and
 * TELEGRAM_CHAT_ID (optional). It never buys, bids or contacts sellers: it only reads listings and messages you.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadBenchmarks, loadConfig, CONFIG_DIR } from '../core/config.ts';
import type { Benchmark, Config, Listing } from '../core/types.ts';
import { mergeDefaults } from '../web/model.ts';
import { getAppToken, searchItems, toListing, type Fetch, type ItemSummary, type Search } from './ebay.ts';
import { buildPlan, markAlerted, parseDbList, type ExistingDoc, type Plan } from './plan.ts';
import { DEFAULT_USER_AGENT, getRedditToken, newPosts, postsToListings } from './reddit.ts';
import { mergeBenchmarks, searchesFromBenchmarks } from './searches.ts';
import { findChatId, sendAlerts } from './telegram.ts';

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
const readJson = <T>(name: string): T => JSON.parse(readFileSync(resolve(CONFIG_DIR, name), 'utf8')) as T;

export type Env = Record<string, string | undefined>;

export interface ScanResult extends Plan {
  searches: Search[];
  sources: { ebay: number; reddit: number | 'not set up' | 'failed'; redditUnpriced?: number };
  alerts: { sent: number; status: string; errors: string[] };
}

export async function runScan(opts: {
  clientId: string;
  clientSecret: string;
  fetch: Fetch;
  existing: ExistingDoc[];
  settings: ExistingDoc[];
  meta: ExistingDoc[];
  now?: Date;
  /** Reddit and Telegram keys. Defaults to process.env. */
  env?: Env;
}): Promise<ScanResult> {
  const now = opts.now ?? new Date();
  const env = opts.env ?? process.env;
  const savedConfig = opts.settings.find((d) => d.id === 'config')?.data.config;
  const savedBench = opts.settings.find((d) => d.id === 'benchmarks')?.data.items as Benchmark[] | undefined;
  const config = mergeDefaults(loadConfig(), savedConfig) as Config;
  const benchmarks = mergeBenchmarks(savedBench, loadBenchmarks().items);
  const scanCfg = readJson<{ limitPerSearch: number; auctionPassLimit?: number; extraSearches?: Search[] }>('searches.json');
  const searches = searchesFromBenchmarks(benchmarks, scanCfg.extraSearches ?? []);

  // eBay
  const token = await getAppToken(opts.clientId, opts.clientSecret, opts.fetch);
  const scanned: Listing[] = [];
  const errors: string[] = [];
  const add = (items: ItemSummary[]) => {
    for (const item of items) {
      const l = toListing(item);
      if (l) scanned.push(l);
    }
  };
  for (const s of searches) {
    try {
      const items = await searchItems(token, s, scanCfg.limitPerSearch, opts.fetch);
      add(items);
      // A full page means older listings were cut off: fetch the auctions closest to ending as well.
      if (scanCfg.auctionPassLimit && items.length >= scanCfg.limitPerSearch) {
        add(await searchItems(token, s, scanCfg.auctionPassLimit, opts.fetch, { buyingOptions: ['AUCTION'], sort: 'endingSoonest' }));
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  const ebayCount = scanned.length;

  // Reddit
  let reddit: ScanResult['sources']['reddit'] = 'not set up';
  let redditUnpriced: number | undefined;
  const rId = env.REDDIT_CLIENT_ID?.trim();
  const rSecret = env.REDDIT_CLIENT_SECRET?.trim();
  if (rId && rSecret) {
    const ua = env.REDDIT_USER_AGENT?.trim() || DEFAULT_USER_AGENT;
    try {
      const rToken = await getRedditToken(rId, rSecret, ua, opts.fetch);
      const result = postsToListings(await newPosts(rToken, ua, opts.fetch));
      scanned.push(...result.listings);
      reddit = result.listings.length;
      redditUnpriced = result.unpriced;
    } catch (e) {
      reddit = 'failed';
      errors.push((e as Error).message);
    }
  }

  const plan = buildPlan(opts.existing, scanned, benchmarks, config, now, errors);

  // Telegram
  const alerts: ScanResult['alerts'] = { sent: 0, status: 'not set up', errors: [] };
  const tgToken = env.TELEGRAM_BOT_TOKEN?.trim();
  const tgMeta = opts.meta.find((d) => d.id === 'telegram');
  if (tgToken) {
    try {
      let chatId = env.TELEGRAM_CHAT_ID?.trim() || (tgMeta?.data.chatId as string | undefined);
      if (!chatId) {
        chatId = await findChatId(tgToken, opts.fetch);
        if (chatId) {
          plan.sets.push({ path: 'meta/telegram', body: { chatId, linkedAt: now.toISOString() }, ...(tgMeta ? { ifVersion: tgMeta.version } : {}) });
        }
      }
      if (!chatId) {
        alerts.status = 'waiting for you to send /start to the bot';
      } else {
        const alertCfg = readJson<{ maxPerRun: number; auctionAlertHours?: number; dashboardUrl?: string }>('alerts.json');
        // An auction is sent once it is close to ending; until then the current bid says little.
        const soon = now.getTime() + (alertCfg.auctionAlertHours ?? 6) * 3600_000;
        const due = plan.newDeals.filter((d) => !d.isAuction || (d.endsAt !== undefined && new Date(d.endsAt).getTime() <= soon));
        const r = await sendAlerts(tgToken, chatId, due, { ...alertCfg, now }, opts.fetch);
        markAlerted(plan, opts.existing, r.sent, now);
        alerts.sent = r.sent.length;
        alerts.errors = r.errors;
        alerts.status = r.errors.length ? 'some alerts failed' : 'on';
      }
    } catch (e) {
      alerts.status = 'failed';
      alerts.errors.push((e as Error).message);
    }
  }

  const metaDoc = opts.meta.find((d) => d.id === 'scan');
  const sources = { ebay: ebayCount, reddit, ...(redditUnpriced !== undefined ? { redditUnpriced } : {}) };
  plan.sets.push({
    path: 'meta/scan',
    body: {
      ...plan.summary,
      searches: searches.map((s) => s.q),
      sources,
      alerts: { status: alerts.status, sent: alerts.sent },
      unpricedBenchmarks: benchmarks.filter((b) => b.price === null).map((b) => b.label),
    },
    ...(metaDoc ? { ifVersion: metaDoc.version } : {}),
  });
  return { ...plan, searches, sources, alerts };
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
  writeFileSync(
    resolve(outDir, 'plan.json'),
    JSON.stringify({ setBatches, deleteBatches, summary: plan.summary, sources: plan.sources, alerts: plan.alerts, newDeals: plan.newDeals }, null, 2),
  );

  const s = plan.summary;
  console.log(`Scan at ${s.runAt}: ${s.found} results, ${s.stored} kept, ${s.deals} deals.`);
  const r = plan.sources.reddit;
  console.log(
    `Sources: eBay ${plan.sources.ebay} results from ${plan.searches.length} searches; Reddit ${typeof r === 'number' ? `${r} priced items${plan.sources.redditUnpriced ? ` (${plan.sources.redditUnpriced} without a clear price skipped)` : ''}` : r}.`,
  );
  console.log(`Telegram alerts: ${plan.alerts.status}${plan.alerts.sent ? `, ${plan.alerts.sent} deals sent` : ''}.`);
  for (const e of plan.alerts.errors) console.error(`Alert error: ${e}`);
  console.log(`Writes: ${s.added} new, ${s.changed} changed, ${s.removed} removed, plus meta/scan.`);
  if (plan.newDeals.length) {
    console.log('New deals:');
    for (const d of plan.newDeals) console.log(`  £${d.ebayProfit.toFixed(2)} profit  ${d.title}${d.isAuction ? ' (auction)' : ''}${d.source !== 'ebay' ? ` [${d.source}]` : ''}`);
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
