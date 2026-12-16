import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyerFee } from '../src/core/fees.ts';
import { loadConfig } from '../src/core/config.ts';
import { SOURCES, sourceLabel } from '../src/core/sources.ts';
import { sourceLine } from '../src/web/sourceLine.ts';
import type { Listing } from '../src/core/types.ts';

const config = loadConfig();
const base: Listing = { source: 'reddit', id: 'r1', title: 'RTX 3080 10GB', price: 300, postage: 10, buyingOption: 'FIXED_PRICE' };

test('new manual sources charge no buyer fee and say why', () => {
  assert.deepEqual(buyerFee({ ...base, source: 'reddit' }, config), {
    amount: 0,
    label: 'No buyer fee (pay with PayPal Goods & Services for protection)',
  });
  assert.equal(buyerFee({ ...base, source: 'cex' }, config).label, 'No buyer fee (shop price)');
  assert.equal(buyerFee({ ...base, source: 'backmarket' }, config).amount, 0);
  assert.equal(buyerFee({ ...base, source: 'ocuk' }, config).amount, 0);
});

test('every source has a label', () => {
  assert.equal(new Set(SOURCES.map((s) => s.id)).size, SOURCES.length);
  assert.equal(sourceLabel('ocuk', 'label'), 'Overclockers UK forum');
  assert.equal(sourceLabel('reddit'), 'Reddit');
});

test('source line: live scan shows UK time, failures and staleness', () => {
  const now = new Date('2026-12-16T18:00:00Z');
  const live = [{ fetchedAt: '2026-12-16T12:00:00Z' }];
  assert.equal(
    sourceLine(live, { runAt: '2026-12-16T17:30:00Z', errors: [] }, now),
    'Live eBay listings, last checked 16 Dec 2026, 17:30.',
  );
  assert.equal(
    sourceLine(live, { runAt: '2026-12-16T13:30:00Z', errors: ['rtx 3090: 500'] }, now),
    'Live eBay listings, last checked 16 Dec 2026, 13:30. 1 search failed on the last check. No check for over 4 hours, so some listings may have sold.',
  );
});

test('source line: mock data says so, and empty scans are explained', () => {
  const now = new Date('2026-12-16T18:00:00Z');
  assert.match(sourceLine([{ mock: true, fetchedAt: '2026-12-16T10:00:00Z' }], undefined, now) ?? '', /^Mock eBay listings for testing, not live/);
  assert.equal(sourceLine([], undefined, now), undefined);
  assert.equal(sourceLine([], { runAt: '2026-06-16T17:00:00Z' }, now), 'No matching eBay listings on the last check, 16 Jun 2026, 18:00.');
});
