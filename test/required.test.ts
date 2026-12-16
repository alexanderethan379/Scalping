// The four tests from the brief. These must always pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateProfit, checkDeal } from '../src/core/profit.ts';
import { matchTitle } from '../src/core/match/index.ts';
import { config, catalogue } from './helpers.ts';

test('Buy 300, sell 400: fees 49.68, eBay profit 40.32, local profit 100, flagged', () => {
  const p = calculateProfit(400, 300, config);
  assert.equal(p.fees, 49.68);
  assert.equal(p.ebayProfit, 40.32);
  assert.equal(p.localProfit, 100);
  assert.equal(checkDeal(400, p, config).flag, 'deal');
});

test('Buy 220, sell 299: fees 37.26, eBay profit 31.74, local profit 79, flagged', () => {
  const p = calculateProfit(299, 220, config);
  assert.equal(p.fees, 37.26);
  assert.equal(p.ebayProfit, 31.74);
  assert.equal(p.localProfit, 79);
  assert.equal(checkDeal(299, p, config).flag, 'deal');
});

test('"RTX 3080 Ti 12GB" never matches RTX 3080 10GB', () => {
  const m = matchTitle('RTX 3080 Ti 12GB', catalogue);
  assert.equal(m.status, 'matched');
  assert.ok(m.status === 'matched' && m.benchmark.id === 'rtx-3080-ti-12gb');
  for (const title of ['RTX 3080 Ti 12GB', 'rtx3080ti 12gb', 'NVIDIA GeForce RTX 3080Ti 12 GB', 'RTX 3080 TI']) {
    const r = matchTitle(title, catalogue);
    assert.ok(!(r.status === 'matched' && r.benchmark.id === 'rtx-3080-10gb'), title);
  }
});

test('"RTX 3080 box only" is excluded', () => {
  assert.equal(matchTitle('RTX 3080 box only', catalogue).status, 'excluded');
});
