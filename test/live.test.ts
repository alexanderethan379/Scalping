import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchUrl, toListing, type Fetch, type ItemSummary } from '../src/live/ebay.ts';
import { buildPlan, docId, markAlerted, parseDbList, type ExistingDoc } from '../src/live/plan.ts';
import { runScan } from '../src/live/scan.ts';
import { mergeBenchmarks, searchesFromBenchmarks } from '../src/live/searches.ts';
import type { Benchmark } from '../src/core/types.ts';
import { catalogue, config, TODAY } from './helpers.ts';

const item = (over: Partial<ItemSummary>): ItemSummary => ({
  itemId: 'v1|111|0',
  title: 'RTX 3080 10GB Founders Edition',
  price: { value: '255.00', currency: 'GBP' },
  buyingOptions: ['FIXED_PRICE', 'BEST_OFFER'],
  itemWebUrl: 'https://www.ebay.co.uk/itm/111',
  itemCreationDate: '2026-12-16T10:00:00.000Z',
  seller: { username: 'seller1', feedbackPercentage: '99.5', feedbackScore: 812, sellerAccountType: 'BUSINESS' },
  shippingOptions: [{ shippingCostType: 'FIXED', shippingCost: { value: '10.00', currency: 'GBP' } }],
  ...over,
});

test('search asks EBAY_GB for UK fixed-price and auction listings in the price range, newest first', () => {
  const u = new URL(searchUrl({ q: 'rtx 3080', categoryId: '27386', minPrice: 80, maxPrice: 500 }, 100));
  assert.equal(u.pathname, '/buy/browse/v1/item_summary/search');
  assert.equal(u.searchParams.get('q'), 'rtx 3080');
  assert.equal(u.searchParams.get('category_ids'), '27386');
  assert.equal(u.searchParams.get('sort'), 'newlyListed');
  assert.equal(u.searchParams.get('limit'), '100');
  const f = u.searchParams.get('filter')!;
  for (const part of ['buyingOptions:{FIXED_PRICE|AUCTION}', 'itemLocationCountry:GB', 'deliveryCountry:GB', 'price:[80..500]', 'priceCurrency:GBP']) {
    assert.ok(f.includes(part), part);
  }
});

test('maps a fixed-price eBay result', () => {
  const l = toListing(item({}))!;
  assert.equal(l.price, 255);
  assert.equal(l.postage, 10);
  assert.equal(l.buyingOption, 'FIXED_PRICE');
  assert.equal(l.sellerType, 'business');
  assert.equal(l.sellerFeedbackPercent, 99.5);
  assert.equal(l.sellerFeedbackScore, 812);
  assert.equal(l.listedAt, '2026-12-16T10:00:00.000Z');
  assert.equal(l.postageUnknown, undefined);
});

test('maps an auction to its current bid, bids and end time', () => {
  const l = toListing(
    item({
      buyingOptions: ['AUCTION'],
      price: { value: '99.00', currency: 'GBP' },
      currentBidPrice: { value: '120.00', currency: 'GBP' },
      bidCount: 4,
      itemEndDate: '2026-12-17T20:00:00.000Z',
      seller: { username: 'p', feedbackPercentage: '100.0', feedbackScore: 5, sellerAccountType: 'INDIVIDUAL' },
    }),
  )!;
  assert.equal(l.buyingOption, 'AUCTION');
  assert.equal(l.price, 120);
  assert.equal(l.bidCount, 4);
  assert.equal(l.endsAt, '2026-12-17T20:00:00.000Z');
  assert.equal(l.sellerType, 'private');
});

test('no postage price is flagged, cheapest option is used, non-GBP prices are skipped', () => {
  assert.equal(toListing(item({ shippingOptions: [{ shippingCostType: 'CALCULATED' }] }))!.postageUnknown, true);
  const two = toListing(
    item({
      shippingOptions: [
        { shippingCost: { value: '12.00', currency: 'GBP' } },
        { shippingCost: { value: '6.50', currency: 'GBP' } },
      ],
    }),
  )!;
  assert.equal(two.postage, 6.5);
  assert.equal(toListing(item({ price: { value: '300', currency: 'EUR' } })), undefined);
  assert.equal(toListing(item({ seller: { username: 'x' } }))!.sellerType, 'unknown');
});

test('database ids are safe and the list file is parsed', () => {
  assert.equal(docId('v1|123456789012|0'), 'v1~123456789012~0');
  const docs = parseDbList('{"notice":"x","data":{"a":1},"id":"d1","version":3}\n\n{"bad":true}\n');
  assert.deepEqual(docs, [{ notice: 'x', data: { a: 1 }, id: 'd1', version: 3 }]);
});

const listing = (id: string, title: string, price: number, extra = {}) => ({
  source: 'ebay' as const,
  id,
  title,
  price,
  postage: 10,
  buyingOption: 'FIXED_PRICE' as const,
  sellerType: 'business' as const,
  ...extra,
});

test('plan adds new listings, skips unchanged ones, updates changes and removes what eBay no longer shows', () => {
  const existing: ExistingDoc[] = [
    { id: 'same', version: 2, data: { ...listing('same', 'RTX 3070 8GB', 250), verdict: 'no_deal', fetchedAt: '2026-12-15T00:00:00Z' } },
    { id: 'moved', version: 5, data: { ...listing('moved', 'RTX 3080 10GB', 320), verdict: 'no_deal' } },
    { id: 'gone', version: 1, data: { ...listing('gone', 'RTX 3090 24GB', 900), verdict: 'no_deal' } },
    { id: 'mock-01', version: 1, data: { mock: true, title: 'x' } },
  ];
  const scanned = [
    listing('same', 'RTX 3070 8GB', 250),
    listing('moved', 'RTX 3080 10GB', 260), // price dropped into deal territory
    listing('new', 'RTX 3060 12GB', 190),
    listing('junk', 'RTX 3080 box only', 15), // excluded: not stored
  ];
  const plan = buildPlan(existing, scanned, catalogue, config, TODAY);
  const paths = plan.sets.map((s) => s.path).sort();
  assert.deepEqual(paths, ['listings/moved', 'listings/new']);
  assert.equal(plan.sets.find((s) => s.path === 'listings/moved')!.ifVersion, 5);
  assert.equal(plan.sets.find((s) => s.path === 'listings/new')!.ifVersion, undefined);
  assert.deepEqual(plan.deletes.map((d) => d.path).sort(), ['listings/gone', 'listings/mock-01']);
  assert.equal(plan.summary.added, 1);
  assert.equal(plan.summary.changed, 1);
  assert.equal(plan.summary.removed, 2);
  assert.deepEqual(plan.newDeals.map((d) => d.id).sort(), ['moved', 'new']);
});

test('a "For parts or not working" listing is never a new deal, and a stored one is removed', () => {
  const parts = { condition: 'For parts or not working' };
  const existing: ExistingDoc[] = [
    { id: 'old', version: 3, data: { ...listing('old', 'RTX 3080 10GB', 255, parts), verdict: 'deal' } },
  ];
  const scanned = [listing('old', 'RTX 3080 10GB', 255, parts), listing('fresh', 'RTX 3080 10GB', 255, parts)];
  const plan = buildPlan(existing, scanned, catalogue, config, TODAY);
  assert.deepEqual(plan.newDeals, []);
  assert.deepEqual(plan.sets, []);
  assert.deepEqual(plan.deletes, [{ path: 'listings/old', ifVersion: 3 }]);
});

test('a failed search keeps stored listings, but still clears mock ones', () => {
  const existing: ExistingDoc[] = [
    { id: 'gone', version: 1, data: { ...listing('gone', 'RTX 3090 24GB', 900) } },
    { id: 'mock-01', version: 1, data: { mock: true } },
  ];
  const plan = buildPlan(existing, [], catalogue, config, TODAY, ['eBay search "rtx 3090" failed (500)']);
  assert.deepEqual(plan.deletes.map((d) => d.path), ['listings/mock-01']);
});

test('a deal already alerted is not a new deal, and keeps its alert time', () => {
  const existing: ExistingDoc[] = [
    { id: 'd', version: 1, data: { ...listing('d', 'RTX 3080 10GB', 255), verdict: 'deal', alertedAt: '2026-12-16T09:00:00Z' } },
  ];
  const plan = buildPlan(existing, [listing('d', 'RTX 3080 10GB', 250)], catalogue, config, TODAY);
  assert.equal(plan.newDeals.length, 0);
  assert.equal(plan.sets[0]!.body.alertedAt, '2026-12-16T09:00:00Z');
});

interface FakeCall {
  url: string;
  body?: string;
}

/** A fake eBay, Reddit and Telegram. eBay answers by search words; everything else by URL. */
function fakeNet(ebay: (q: string, url: URL) => ItemSummary[], extra: (url: string, body?: string) => unknown = () => undefined) {
  const calls: FakeCall[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, ...(init?.body ? { body: init.body } : {}) });
    const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json, text: async () => '' });
    if (url.includes('/oauth2/token')) {
      assert.match(init!.headers!.Authorization!, /^Basic /);
      assert.equal(Buffer.from(init!.headers!.Authorization!.slice(6), 'base64').toString(), 'id:secret');
      return ok({ access_token: 'T' });
    }
    if (url.includes('/buy/browse/')) {
      assert.equal(init!.headers!.Authorization, 'Bearer T');
      assert.equal(init!.headers!['X-EBAY-C-MARKETPLACE-ID'], 'EBAY_GB');
      const u = new URL(url);
      return ok({ itemSummaries: ebay(u.searchParams.get('q')!, u) });
    }
    const json = extra(url, init?.body);
    if (json === undefined) throw new Error(`unexpected call ${url}`);
    return ok(json);
  };
  return { calls, fetch };
}

const savedOnly = (bench: Benchmark[]): ExistingDoc[] => [{ id: 'benchmarks', version: 1, data: { items: bench } }];

test('full scan against a fake eBay: one search per priced benchmark model, using the saved benchmarks', async () => {
  const net = fakeNet((q) =>
    q === 'rtx 3080' ? [item({}), item({ itemId: 'v1|222|0', title: 'RTX 3080 Ti 12GB', price: { value: '350', currency: 'GBP' } })] : [],
  );
  const bench = catalogue.map((b) => (b.id === 'rtx-3080-10gb' ? { ...b, price: 300 } : b));
  const plan = await runScan({
    clientId: 'id',
    clientSecret: 'secret',
    fetch: net.fetch,
    existing: [],
    settings: savedOnly(bench),
    meta: [{ id: 'scan', version: 7, data: {} }],
    now: TODAY,
    env: {},
  });
  const qs = net.calls.filter((c) => c.url.includes('/buy/browse/')).map((c) => new URL(c.url).searchParams.get('q'));
  // The saved RTX 30 items, plus every priced default the page has never saved (RTX 40, AMD, RAM...).
  for (const q of ['rtx 3060', 'rtx 3070', 'rtx 3080', 'rtx 3080 ti', 'rtx 3090', 'rtx 4090', 'rx 7900 xtx', 'ddr4 32gb']) assert.ok(qs.includes(q), q);
  assert.equal(new Set(qs).size, qs.length, 'no search runs twice');
  const r3080 = new URL(net.calls.find((c) => new URL(c.url).searchParams.get('q') === 'rtx 3080')!.url);
  // The bottom of the range is 20% of the saved £300; the top also covers the RTX 3080 12GB default.
  assert.ok(r3080.searchParams.get('filter')!.includes('price:[60..'));
  const ids = plan.sets.map((s) => s.path);
  assert.ok(ids.includes('listings/v1~111~0'));
  assert.ok(ids.includes('listings/v1~222~0'));
  assert.equal(plan.sets.at(-1)!.path, 'meta/scan');
  assert.equal(plan.sets.at(-1)!.ifVersion, 7);
  // With the saved £300 benchmark, a £265 3080 is not a deal; the 3080 Ti at £360 is.
  assert.deepEqual(plan.newDeals.map((d) => d.id), ['v1~222~0']);
  assert.equal(plan.sources.reddit, 'not set up');
  assert.equal(plan.alerts.status, 'not set up');
});

test('a full page of results also fetches the auctions ending soonest', async () => {
  const page = Array.from({ length: 100 }, (_, i) => item({ itemId: `v1|${1000 + i}|0`, title: 'RTX 3070 8GB', price: { value: '330', currency: 'GBP' } }));
  const net = fakeNet((q, u) => {
    if (q !== 'rtx 3070') return [];
    if (u.searchParams.get('sort') === 'endingSoonest') {
      assert.ok(u.searchParams.get('filter')!.includes('buyingOptions:{AUCTION}'));
      return [item({ itemId: 'v1|9|0', title: 'RTX 3070 8GB', buyingOptions: ['AUCTION'], currentBidPrice: { value: '150', currency: 'GBP' }, bidCount: 3, itemEndDate: '2026-12-16T13:00:00Z' })];
    }
    return page;
  });
  const plan = await runScan({ clientId: 'id', clientSecret: 'secret', fetch: net.fetch, existing: [], settings: savedOnly(catalogue), meta: [], now: TODAY, env: {} });
  const ending = net.calls.filter((c) => c.url.includes('sort=endingSoonest'));
  assert.equal(ending.length, 1);
  assert.ok(plan.sets.some((s) => s.path === 'listings/v1~9~0'));
});

test('saved benchmarks win, defaults fill gaps, and a saved blank never hides a default price', () => {
  const defaults = catalogue;
  const saved = [{ ...defaults[0]!, price: 111 }, { ...defaults[5]!, price: null }];
  const merged = mergeBenchmarks(saved, defaults.map((d) => (d.id === defaults[5]!.id ? { ...d, price: 150 } : d)));
  assert.equal(merged.find((b) => b.id === defaults[0]!.id)!.price, 111);
  assert.equal(merged.find((b) => b.id === defaults[5]!.id)!.price, 150);
  assert.equal(merged.length, defaults.length);
});

test('search words and price range for each kind of item', () => {
  const s = searchesFromBenchmarks([
    { id: 'a', kind: 'gpu', label: 'RTX 3060 8GB', model: '3060', variant: '', vramGb: 8, price: 200, lastUpdated: null },
    { id: 'b', kind: 'gpu', label: 'RTX 3060 12GB', model: '3060', variant: '', vramGb: 12, price: 300, lastUpdated: null },
    { id: 'c', kind: 'gpu', brand: 'amd', label: 'RX 7900 XTX 24GB', model: '7900', variant: 'xtx', vramGb: 24, price: 1000, lastUpdated: null },
    { id: 'd', kind: 'ram', label: '32GB DDR5 laptop', generation: 'DDR5', totalGb: 32, sticks: 2, formFactor: 'laptop', price: 280, lastUpdated: null },
    { id: 'e', kind: 'gpu', label: 'RTX 5090 32GB', model: '5090', variant: '', vramGb: 32, price: null, lastUpdated: null },
  ]);
  assert.deepEqual(s, [
    { q: 'rtx 3060', categoryId: '27386', minPrice: 40, maxPrice: 300 },
    { q: 'rx 7900 xtx', categoryId: '27386', minPrice: 200, maxPrice: 1000 },
    { q: 'ddr5 32gb (sodimm, so-dimm, laptop)', categoryId: '170083', minPrice: 56, maxPrice: 280 },
  ]);
});

test('a new deal is sent to Telegram once, and the alert time is saved', async () => {
  const net = fakeNet(
    (q) => (q === 'rtx 3080 ti' ? [item({ itemId: 'v1|222|0', title: 'RTX 3080 Ti 12GB', price: { value: '350', currency: 'GBP' } })] : []),
    (url, body) => {
      if (url.endsWith('/getUpdates')) return { ok: true, result: [{ message: { text: '/start', chat: { id: 42, type: 'private' } } }] };
      if (url.endsWith('/sendMessage')) {
        assert.equal(JSON.parse(body!).chat_id, '42');
        return { ok: true, result: { message_id: 1 } };
      }
      return undefined;
    },
  );
  const env = { TELEGRAM_BOT_TOKEN: 'BOT' };
  const plan = await runScan({ clientId: 'id', clientSecret: 'secret', fetch: net.fetch, existing: [], settings: savedOnly(catalogue), meta: [], now: TODAY, env });
  assert.deepEqual(plan.alerts.errors, []);
  assert.equal(plan.alerts.sent, 1);
  assert.equal(plan.alerts.status, 'on');
  const listing = plan.sets.find((s) => s.path === 'listings/v1~222~0')!;
  assert.equal(listing.body.alertedAt, TODAY.toISOString());
  assert.deepEqual(plan.sets.find((s) => s.path === 'meta/telegram')!.body.chatId, '42');
  // The token never ends up in what is stored.
  assert.ok(!JSON.stringify(plan.sets).includes('BOT'));

  // Next hour: already alerted, so nothing is sent.
  const existing: ExistingDoc[] = [{ id: 'v1~222~0', version: 1, data: listing.body }];
  const meta: ExistingDoc[] = [{ id: 'telegram', version: 1, data: { chatId: '42' } }];
  const before = net.calls.length;
  const again = await runScan({ clientId: 'id', clientSecret: 'secret', fetch: net.fetch, existing, settings: savedOnly(catalogue), meta, now: TODAY, env });
  assert.equal(again.alerts.sent, 0);
  assert.ok(!net.calls.slice(before).some((c) => c.url.includes('api.telegram.org')), 'no Telegram calls at all');
});

test('an auction deal is only sent once it ends within 6 hours', async () => {
  const auction = (id: string, ends: string) =>
    item({ itemId: id, title: 'RTX 3080 Ti 12GB', buyingOptions: ['AUCTION'], currentBidPrice: { value: '200', currency: 'GBP' }, bidCount: 2, itemEndDate: ends });
  const sentTitles: string[] = [];
  const net = fakeNet(
    (q) => (q === 'rtx 3080 ti' ? [auction('v1|1|0', '2026-12-16T15:00:00Z'), auction('v1|2|0', '2026-12-19T12:00:00Z')] : []),
    (url, body) => {
      if (url.endsWith('/sendMessage')) {
        sentTitles.push(JSON.parse(body!).text);
        return { ok: true, result: {} };
      }
      return undefined;
    },
  );
  const plan = await runScan({
    clientId: 'id', clientSecret: 'secret', fetch: net.fetch, existing: [], settings: savedOnly(catalogue),
    meta: [], now: TODAY, env: { TELEGRAM_BOT_TOKEN: 'BOT', TELEGRAM_CHAT_ID: '7' },
  });
  assert.equal(plan.alerts.sent, 1);
  assert.equal(sentTitles.length, 1);
  assert.match(sentTitles[0]!, /Ends in 3h 0m, 2 bids so far/);
  assert.equal(plan.sets.find((s) => s.path === 'listings/v1~1~0')!.body.alertedAt, TODAY.toISOString());
  assert.equal(plan.sets.find((s) => s.path === 'listings/v1~2~0')!.body.alertedAt, undefined);
});

test('a deal stored before alerts were on is sent, and marked without changing anything else', () => {
  const data = { ...listing('d', 'RTX 3080 Ti 12GB', 300), verdict: 'deal', fetchedAt: '2026-12-15T00:00:00Z' };
  const existing: ExistingDoc[] = [{ id: 'd', version: 4, data }];
  const plan = buildPlan(existing, [listing('d', 'RTX 3080 Ti 12GB', 300)], catalogue, config, TODAY);
  assert.equal(plan.sets.length, 0);
  assert.deepEqual(plan.newDeals.map((d) => d.id), ['d']);
  markAlerted(plan, existing, ['d'], TODAY);
  assert.deepEqual(plan.sets, [{ path: 'listings/d', body: { ...data, alertedAt: TODAY.toISOString() }, ifVersion: 4 }]);
});

test('r/HardwareSwapUK posts are read through the official API when Reddit keys are set', async () => {
  const net = fakeNet(
    () => [],
    (url, body) => {
      if (url === 'https://www.reddit.com/api/v1/access_token') {
        assert.equal(body, 'grant_type=client_credentials');
        return { access_token: 'R' };
      }
      if (url.startsWith('https://oauth.reddit.com/r/HardwareSwapUK/new')) {
        return {
          data: {
            children: [
              { data: { id: 'abc', title: '[UK-Leeds] [H] RTX 3080 Ti [W] PayPal', selftext: 'Gigabyte RTX 3080 Ti 12GB Gaming OC - £340 shipped', permalink: '/r/HardwareSwapUK/comments/abc/x/', author: 'u1', created_utc: 1797500000 } },
            ],
          },
        };
      }
      return undefined;
    },
  );
  const env = { REDDIT_CLIENT_ID: 'rid', REDDIT_CLIENT_SECRET: 'rsecret' };
  const plan = await runScan({ clientId: 'id', clientSecret: 'secret', fetch: net.fetch, existing: [], settings: savedOnly(catalogue), meta: [], now: TODAY, env });
  assert.equal(plan.sources.reddit, 1);
  const doc = plan.sets.find((s) => s.path === 'listings/reddit-abc-1')!;
  assert.equal(doc.body.source, 'reddit');
  assert.equal(doc.body.price, 340);
  assert.equal(doc.body.url, 'https://www.reddit.com/r/HardwareSwapUK/comments/abc/x/');
  assert.deepEqual(plan.newDeals.map((d) => d.id), ['reddit-abc-1']);
});

test('a Reddit failure is reported and keeps stored listings', async () => {
  const net = fakeNet(() => [], (url) => (url.includes('reddit.com') ? undefined : undefined));
  const existing: ExistingDoc[] = [{ id: 'gone', version: 1, data: { ...listing('gone', 'RTX 3090 24GB', 900) } }];
  const plan = await runScan({ clientId: 'id', clientSecret: 'secret', fetch: net.fetch, existing, settings: savedOnly(catalogue), meta: [], now: TODAY, env: { REDDIT_CLIENT_ID: 'a', REDDIT_CLIENT_SECRET: 'b' } });
  assert.equal(plan.sources.reddit, 'failed');
  assert.equal(plan.deletes.length, 0);
});

test('a bad key gives a clear error', async () => {
  const fakeFetch: Fetch = async () => ({ ok: false, status: 401, json: async () => ({}), text: async () => '{"error":"invalid_client"}' });
  await assert.rejects(
    runScan({ clientId: 'id', clientSecret: 'bad', fetch: fakeFetch, existing: [], settings: [], meta: [], now: TODAY, env: {} }),
    /eBay sign-in failed \(401\)/,
  );
});
