import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchUrl, toListing, type Fetch, type ItemSummary } from '../src/live/ebay.ts';
import { buildPlan, docId, parseDbList, type ExistingDoc } from '../src/live/plan.ts';
import { runScan } from '../src/live/scan.ts';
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

test('full scan against a fake eBay: signs in, searches each model, uses the saved benchmarks', async () => {
  const calls: string[] = [];
  const fakeFetch: Fetch = async (url, init) => {
    calls.push(url);
    if (url.includes('/oauth2/token')) {
      assert.match(init!.headers!.Authorization!, /^Basic /);
      assert.equal(Buffer.from(init!.headers!.Authorization!.slice(6), 'base64').toString(), 'id:secret');
      return { ok: true, status: 200, json: async () => ({ access_token: 'T' }), text: async () => '' };
    }
    assert.equal(init!.headers!.Authorization, 'Bearer T');
    assert.equal(init!.headers!['X-EBAY-C-MARKETPLACE-ID'], 'EBAY_GB');
    const q = new URL(url).searchParams.get('q');
    const items = q === 'rtx 3080' ? [item({}), item({ itemId: 'v1|222|0', title: 'RTX 3080 Ti 12GB', price: { value: '350', currency: 'GBP' } })] : [];
    return { ok: true, status: 200, json: async () => ({ itemSummaries: items }), text: async () => '' };
  };
  const bench = catalogue.map((b) => (b.id === 'rtx-3080-10gb' ? { ...b, price: 300 } : b));
  const plan = await runScan({
    clientId: 'id',
    clientSecret: 'secret',
    fetch: fakeFetch,
    existing: [],
    settings: [{ id: 'benchmarks', version: 1, data: { items: bench } }],
    meta: [{ id: 'scan', version: 7, data: {} }],
    now: TODAY,
  });
  assert.equal(calls.length, 6); // token + 5 searches
  const ids = plan.sets.map((s) => s.path);
  assert.ok(ids.includes('listings/v1~111~0'));
  assert.ok(ids.includes('listings/v1~222~0'));
  assert.equal(plan.sets.at(-1)!.path, 'meta/scan');
  assert.equal(plan.sets.at(-1)!.ifVersion, 7);
  // With the saved £300 benchmark, a £265 3080 is not a deal; the 3080 Ti at £360 is.
  assert.deepEqual(plan.newDeals.map((d) => d.id), ['v1~222~0']);
});

test('a bad key gives a clear error', async () => {
  const fakeFetch: Fetch = async () => ({ ok: false, status: 401, json: async () => ({}), text: async () => '{"error":"invalid_client"}' });
  await assert.rejects(
    runScan({ clientId: 'id', clientSecret: 'bad', fetch: fakeFetch, existing: [], settings: [], meta: [], now: TODAY }),
    /eBay sign-in failed \(401\)/,
  );
});
