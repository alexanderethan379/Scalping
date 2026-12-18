import { test } from 'node:test';
import assert from 'node:assert/strict';
import { havePart, postsToListings, wantPart, type RedditPost } from '../src/live/reddit.ts';

const post = (over: Partial<RedditPost>): RedditPost => ({
  id: 'p1',
  title: '[UK-London] [H] RTX 3080 10GB [W] PayPal, Cash',
  selftext: 'Selling my RTX 3080 10GB FE, works perfectly. £350 shipped. Timestamps: imgur.com/x',
  permalink: '/r/HardwareSwapUK/comments/p1/t/',
  author: 'seller',
  created_utc: 1797500000,
  ...over,
});

test('reads the have and want parts of a title', () => {
  assert.equal(havePart('[UK-Leeds] [H] RTX 3080, 32GB DDR4 [W] PayPal'), 'RTX 3080, 32GB DDR4');
  assert.equal(havePart('[UK-Leeds][H]RX 7900 XTX[W]Cash'), 'RX 7900 XTX');
  assert.equal(wantPart('[UK-Leeds] [H] RTX 3080 [W] £300 PayPal'), '£300 PayPal');
  assert.equal(havePart('[PC] RTX 3080 worth?'), undefined);
});

test('a single-item sale with one price becomes a listing', () => {
  const { listings } = postsToListings([post({})]);
  assert.equal(listings.length, 1);
  const l = listings[0]!;
  assert.equal(l.id, 'reddit-p1-1');
  assert.equal(l.price, 350);
  assert.equal(l.postage, 0);
  assert.equal(l.postageUnknown, undefined, '"shipped" means postage is included');
  assert.equal(l.source, 'reddit');
  assert.equal(l.sellerType, 'private');
  assert.equal(l.url, 'https://www.reddit.com/r/HardwareSwapUK/comments/p1/t/');
  assert.equal(l.listedAt, new Date(1797500000 * 1000).toISOString());
});

test('several items are priced from their own lines in the post', () => {
  const { listings, unpriced } = postsToListings([
    post({
      title: '[UK-Bristol] [H] RTX 3070, 32GB DDR4, Ryzen 5 5600X [W] PayPal',
      selftext: '- MSI RTX 3070 Gaming X Trio 8GB - £280\n- Corsair Vengeance 32GB (2x16GB) DDR4 3200 - £70 delivered\n- Ryzen 5 5600X - £90',
    }),
  ]);
  assert.equal(unpriced, 0);
  assert.deepEqual(
    listings.map((l) => [l.title, l.price, l.postageUnknown ?? false]),
    [
      ['MSI RTX 3070 Gaming X Trio 8GB', 280, true],
      ['Corsair Vengeance 32GB (2x16GB) DDR4 3200 - delivered', 70, false],
    ],
  );
});

test('items with no clear price, swaps, buying posts and sold posts are skipped', () => {
  const r = postsToListings([
    post({ id: 'a', title: '[UK-X] [H] RTX 3080, RTX 3070 [W] PayPal', selftext: 'Both for £600' }),
    post({ id: 'b', title: '[UK-X] [H] RTX 3080 [W] RX 7900 XTX' }),
    post({ id: 'c', title: '[UK-X] [H] PayPal [W] RTX 3080' }),
    post({ id: 'd', link_flair_text: 'SOLD' }),
    post({ id: 'e', title: '[SOLD] [UK-X] [H] RTX 3080 [W] PayPal' }),
  ]);
  assert.equal(r.listings.length, 0);
  assert.equal(r.unpriced, 2);
});

test('a price in the title works when the body has none', () => {
  const { listings } = postsToListings([post({ title: '[UK-X] [H] RX 6800 XT 16GB [W] £380 PayPal', selftext: 'Collection only, Leeds' })]);
  assert.equal(listings[0]!.price, 380);
  assert.equal(listings[0]!.postageUnknown, undefined);
});
