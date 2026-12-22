import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateListing } from '../src/core/evaluate.ts';
import { staleBenchmarks } from '../src/core/benchmarks.ts';
import { allowanceStatus, taxYearStart } from '../src/core/tradingAllowance.ts';
import type { Benchmark, Listing } from '../src/core/types.ts';
import { catalogue, config, TODAY, withConfig } from './helpers.ts';

const ebay = (title: string, price: number, postage: number, extra: Partial<Listing> = {}): Listing => ({
  source: 'ebay',
  title,
  price,
  postage,
  buyingOption: 'FIXED_PRICE',
  sellerType: 'private',
  ...extra,
});

test('the worked example from the plan: RTX 3080 at £285 + £9.99 is not flagged', () => {
  const e = evaluateListing(ebay('RTX 3080 10GB Founders Edition', 285, 9.99), catalogue, config, TODAY);
  assert.equal(e.buyerFee, 12.1);
  assert.equal(e.totalBuyCost, 307.09);
  assert.equal(e.fees, 49.68);
  assert.equal(e.ebayProfit, 33.23);
  assert.equal(e.localProfit, 92.91);
  assert.equal(e.maxTotalBuyCost, 300);
  assert.equal(e.maxItemPrice, 278.18);
  assert.equal(e.verdict, 'no_deal');
});

test('a business seller listing at £280 total is a deal', () => {
  const e = evaluateListing(ebay('RTX 3080 10GB', 270, 10, { sellerType: 'business' }), catalogue, config, TODAY);
  assert.equal(e.buyerFee, 0);
  assert.equal(e.totalBuyCost, 280);
  assert.equal(e.ebayProfit, 60.32);
  assert.equal(e.verdict, 'deal');
});

test('a 3080 Ti listing is valued against the 3080 Ti benchmark', () => {
  const e = evaluateListing(ebay('RTX 3080 Ti 12GB', 350, 0, { sellerType: 'business' }), catalogue, config, TODAY);
  assert.equal(e.benchmark?.id, 'rtx-3080-ti-12gb');
  assert.equal(e.salePrice, 500);
});

test('blank benchmark: needs benchmark, never scored', () => {
  const e = evaluateListing(ebay('Corsair 32GB (2x16GB) DDR5 6000MHz', 40, 0), catalogue, config, TODAY);
  assert.equal(e.verdict, 'needs_benchmark');
  assert.equal(e.ebayProfit, undefined);
  assert.equal(e.maxItemPrice, undefined);
});

test('possible scam: over 50% below benchmark', () => {
  const e = evaluateListing(ebay('RTX 3090 24GB', 450, 0, { sellerType: 'business' }), catalogue, config, TODAY);
  assert.equal(e.verdict, 'possible_scam');
});

test('auctions are labelled and still give a max bid', () => {
  const e = evaluateListing(ebay('RTX 3070 8GB', 120, 5, { buyingOption: 'AUCTION', bidCount: 3 }), catalogue, config, TODAY);
  assert.equal(e.isAuction, true);
  assert.ok(e.warnings.some((w) => w.startsWith('Auction')));
  assert.ok(e.maxItemPrice! > 0);
});

test('a low current bid on an auction is not marked as a possible scam', () => {
  const e = evaluateListing(ebay('RTX 3070 8GB', 95, 9, { buyingOption: 'AUCTION', bidCount: 2 }), catalogue, config, TODAY);
  assert.equal(e.verdict, 'deal');
  assert.ok(e.warnings.some((w) => w.includes('bidding is still open')));
  const fixed = evaluateListing(ebay('RTX 3070 8GB', 95, 9), catalogue, config, TODAY);
  assert.equal(fixed.verdict, 'possible_scam');
});

test('manual entry from Facebook uses the same verdict with no buyer fee', () => {
  const e = evaluateListing(
    { source: 'facebook', title: 'RTX 3080 10GB collection only', price: 280, postage: 0 },
    catalogue,
    config,
    TODAY,
  );
  assert.equal(e.buyerFee, 0);
  assert.equal(e.totalBuyCost, 280);
  assert.equal(e.verdict, 'deal');
});

test('benchmarks over 7 days old warn but still score', () => {
  const later = new Date('2026-12-24T09:00:00Z'); // 8 days after 2026-12-16
  const e = evaluateListing(ebay('RTX 3080 10GB', 270, 10, { sellerType: 'business' }), catalogue, config, later);
  assert.equal(e.verdict, 'deal');
  assert.equal(e.benchmark?.stale, true);
  assert.ok(e.warnings.some((w) => w.includes('8 days old')));
  const onDay7 = evaluateListing(ebay('RTX 3080 10GB', 270, 10), catalogue, config, new Date('2026-12-23T23:00:00Z'));
  assert.equal(onDay7.benchmark?.stale, false);
  assert.equal(staleBenchmarks(catalogue, later, 7).length, 5); // the blank DDR5 entry is not listed
});

test('a benchmark with a price but no date is stale', () => {
  const items: Benchmark[] = catalogue.map((b) => (b.id === 'rtx-3070-8gb' ? { ...b, lastUpdated: null } : b));
  const e = evaluateListing(ebay('RTX 3070 8GB', 150, 0), items, config, TODAY);
  assert.equal(e.benchmark?.stale, true);
});

test('rates come from config', () => {
  const c = withConfig((c) => {
    c.dealRules.minEbayProfit = 50;
  });
  const e = evaluateListing(ebay('RTX 3080 10GB', 290, 10, { sellerType: 'business' }), catalogue, c, TODAY);
  assert.equal(e.ebayProfit, 40.32);
  assert.equal(e.verdict, 'no_deal');
});

test('tax year starts on 6 April', () => {
  assert.equal(taxYearStart(new Date('2026-12-16T00:00:00Z'), config).toISOString().slice(0, 10), '2026-04-06');
  assert.equal(taxYearStart(new Date('2027-04-05T23:59:00Z'), config).toISOString().slice(0, 10), '2026-04-06');
  assert.equal(taxYearStart(new Date('2027-04-06T00:00:00Z'), config).toISOString().slice(0, 10), '2027-04-06');
});

test('trading allowance counts gross sales since 6 April', () => {
  const sales = [
    { soldAt: '2026-04-05T12:00:00Z', salePrice: 500 }, // last tax year
    { soldAt: '2026-05-01T12:00:00Z', salePrice: 400 },
    { soldAt: '2026-11-20T12:00:00Z', salePrice: 299 },
  ];
  const s = allowanceStatus(sales, config, TODAY);
  assert.equal(s.since, '2026-04-06');
  assert.equal(s.grossSales, 699);
  assert.equal(s.remaining, 301);
  assert.equal(s.over, false);
  const lower = withConfig((c) => (c.tradingAllowance.limit = 600));
  assert.equal(allowanceStatus(sales, lower, TODAY).over, true);
});

test('eBay condition "For parts or not working" is excluded even when the title looks fine', () => {
  const parts = ebay('RTX 3080 10GB', 270, 10, { sellerType: 'business', condition: 'For parts or not working' });
  const e = evaluateListing(parts, catalogue, config, TODAY);
  assert.equal(e.verdict, 'excluded');
  assert.match(e.reasons[0]!, /For parts or not working/);
  assert.equal(e.ebayProfit, undefined);
  // Every other condition is still scored.
  for (const condition of ['Used', 'New', 'Opened – never used', undefined]) {
    const ok = evaluateListing(ebay('RTX 3080 10GB', 270, 10, { sellerType: 'business', ...(condition ? { condition } : {}) }), catalogue, config, TODAY);
    assert.equal(ok.verdict, 'deal', String(condition));
  }
});
