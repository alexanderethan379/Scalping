import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Fetch, ItemSummary } from '../src/live/ebay.ts';
import { estimate, median } from '../src/live/estimate.ts';
import type { Benchmark } from '../src/core/types.ts';

const gpu = (id: string, model: string, variant: string, vramGb: number, price: number | null, brand?: 'amd'): Benchmark => ({
  id, kind: 'gpu', ...(brand ? { brand } : {}), label: id, model, variant, vramGb, price, lastUpdated: null,
});

const items: Benchmark[] = [
  gpu('rtx-3080-10gb', '3080', '', 10, 425),
  gpu('rtx-3080-12gb', '3080', '', 12, null),
  gpu('rx-6800-xt-16gb', '6800', 'xt', 16, null, 'amd'),
  gpu('rx-7800-xt-16gb', '7800', 'xt', 16, null, 'amd'),
];

const summary = (id: string, title: string, price: number): ItemSummary => ({
  itemId: id, title, price: { value: String(price), currency: 'GBP' }, buyingOptions: ['FIXED_PRICE'],
  shippingOptions: [{ shippingCost: { value: '0', currency: 'GBP' } }],
});

/** Answers each search from a table keyed by search words. */
function fakeEbay(table: Record<string, ItemSummary[]>): Fetch {
  return async (url) => {
    const q = new URL(url).searchParams.get('q')!;
    return { ok: true, status: 200, json: async () => ({ itemSummaries: table[q] ?? [] }), text: async () => '' };
  };
}

test('median of used asks x 0.9, dropping the cheap tail', async () => {
  const asks = [100, 480, 490, 500, 510, 520].map((p, i) => summary(`a${i}`, 'RX 6800 XT 16GB Sapphire', p));
  const [r] = await estimate(items, 'T', fakeEbay({ 'rx 6800 xt': asks }), new Set(['rx-6800-xt-16gb']));
  assert.equal(r!.samples, 5, 'the £100 fake is dropped');
  assert.equal(r!.price, 450); // median 500 x 0.9
  assert.equal(r!.lowConfidence, undefined);
  assert.equal(median([1, 3, 2, 4]), 2.5);
});

test('a scarce card is priced from its peer and marked low confidence', async () => {
  const asks = [480, 490, 500, 510, 520].map((p, i) => summary(`a${i}`, 'RX 6800 XT 16GB', p));
  const out = await estimate(items, 'T', fakeEbay({ 'rx 6800 xt': asks }), new Set(['rx-6800-xt-16gb', 'rx-7800-xt-16gb']));
  const r = out.find((e) => e.id === 'rx-7800-xt-16gb')!;
  assert.equal(r.price, 475); // this run's 6800 XT £450 x 1.05, to the nearest £5
  assert.equal(r.lowConfidence, true);
  assert.match(r.basis!, /0 clean used listings on eBay UK, so rx-6800-xt-16gb £450 x 1.05/);
});

test('a 3-listing median far from its peer is replaced by the peer estimate', async () => {
  const asks = [740, 745, 750].map((p, i) => summary(`b${i}`, 'RTX 3080 12GB LHR', p));
  const [r] = await estimate(items, 'T', fakeEbay({ 'rtx 3080': asks }), new Set(['rtx-3080-12gb']));
  assert.equal(r!.price, 475); // saved 3080 10GB £425 x 1.12, not £670 (median £745 x 0.9)
  assert.match(r!.basis!, /3 listings gave £670, too far from its peer/);
});
