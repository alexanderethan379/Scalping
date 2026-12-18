import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateListing } from '../src/core/evaluate.ts';
import type { Listing } from '../src/core/types.ts';
import { matchesFilters, productOf, sortListings } from '../src/web/filters.ts';
import { when } from '../src/web/format.ts';
import { catalogue, config, TODAY } from './helpers.ts';

const ev = (title: string, price: number, extra: Partial<Listing> = {}) =>
  evaluateListing({ source: 'ebay', title, price, postage: 0, buyingOption: 'FIXED_PRICE', sellerType: 'business', ...extra }, catalogue, config, TODAY);
const auction = (title: string, price: number, endsAt: string, extra: Partial<Listing> = {}) =>
  ev(title, price, { buyingOption: 'AUCTION', endsAt, bidCount: 1, ...extra });
const titles = (rows: { listing: Listing }[]) => rows.map((r) => r.listing.title);

test('listings are split into graphics cards and RAM, from the benchmark or the title', () => {
  assert.equal(productOf(ev('RTX 3080 10GB Founders Edition', 270)), 'gpu');
  assert.equal(productOf(ev('Corsair Vengeance 32GB (2x16GB) DDR4 3200MHz', 50)), 'ram');
  // Not matched to a benchmark, still sorted by what the title says it is.
  assert.equal(productOf(ev('RTX 3080 10GB faulty for parts', 100)), 'gpu');
  // A PC with both goes in neither tab, only in "All products".
  assert.equal(productOf(ev('Gaming PC RTX 3080 32GB DDR4', 700)), 'other');
});

test('product and format filters combine', () => {
  const gpuBin = ev('RTX 3080 10GB', 270);
  const ramAuction = auction('32GB (2x16GB) DDR4 3200MHz', 30, '2026-12-16T14:00:00Z');
  assert.equal(matchesFilters(ramAuction, 'ram', 'auction'), true);
  assert.equal(matchesFilters(ramAuction, 'ram', 'buy_now'), false);
  assert.equal(matchesFilters(ramAuction, 'gpu', 'all'), false);
  assert.equal(matchesFilters(gpuBin, 'gpu', 'buy_now'), true);
  assert.equal(matchesFilters(gpuBin, 'all', 'auction'), false);
  assert.equal(matchesFilters(gpuBin, 'all', 'all'), true);
});

test('best profit puts the highest eBay profit first', () => {
  const rows = [ev('RTX 3080 10GB', 280), ev('RTX 3080 10GB', 250), ev('RTX 3080 10GB', 265)];
  assert.deepEqual(sortListings(rows, 'profit', TODAY).map((r) => r.listing.price), [250, 265, 280]);
});

test('ending soon puts live auctions first by end time, then ended auctions and Buy It Now by profit', () => {
  const rows = [
    ev('BIN cheap RTX 3080 10GB', 240),
    auction('Ends in 3h RTX 3080 10GB', 200, '2026-12-16T15:00:00Z'),
    auction('Ended RTX 3080 10GB', 100, '2026-12-16T11:00:00Z'),
    auction('Ends in 20m RTX 3080 10GB', 220, '2026-12-16T12:20:00Z'),
    ev('BIN dear RTX 3080 10GB', 290),
  ];
  assert.deepEqual(titles(sortListings(rows, 'ending', TODAY)), [
    'Ends in 20m RTX 3080 10GB',
    'Ends in 3h RTX 3080 10GB',
    'Ended RTX 3080 10GB',
    'BIN cheap RTX 3080 10GB',
    'BIN dear RTX 3080 10GB',
  ]);
});

test('newly listed puts the newest first and listings with no date last', () => {
  const rows = [
    ev('Yesterday RTX 3080 10GB', 270, { listedAt: '2026-12-15T12:00:00Z' }),
    ev('No date RTX 3080 10GB', 270),
    ev('An hour ago RTX 3080 10GB', 270, { listedAt: '2026-12-16T11:00:00Z' }),
  ];
  assert.deepEqual(titles(sortListings(rows, 'newest', TODAY)), [
    'An hour ago RTX 3080 10GB',
    'Yesterday RTX 3080 10GB',
    'No date RTX 3080 10GB',
  ]);
});

test('listed and end times read as day, month and time in UK time', () => {
  assert.equal(when('2026-12-18T09:14:00Z', 'Europe/London'), '18 Dec, 09:14');
  assert.equal(when('2026-07-18T09:14:00Z', 'Europe/London'), '18 Jul, 10:14');
  assert.equal(when(undefined), '–');
});
