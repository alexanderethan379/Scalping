import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateListing } from '../src/core/evaluate.ts';
import { mockListings } from '../src/mock/listings.ts';
import { catalogue, config, TODAY } from './helpers.ts';

test('mock listings cover every verdict the dashboard shows', () => {
  const verdicts = new Map(mockListings(TODAY).map((l) => [l.id, evaluateListing(l, catalogue, config, TODAY).verdict]));
  assert.equal(verdicts.get('mock-01'), 'deal');
  assert.equal(verdicts.get('mock-02'), 'deal');
  assert.equal(verdicts.get('mock-04'), 'deal');
  assert.equal(verdicts.get('mock-05'), 'no_deal');
  assert.equal(verdicts.get('mock-06'), 'possible_scam');
  assert.equal(verdicts.get('mock-07'), 'excluded');
  assert.equal(verdicts.get('mock-08'), 'check_manually');
  assert.equal(verdicts.get('mock-09'), 'needs_benchmark');
  assert.equal(verdicts.get('mock-10'), 'check_manually');
  assert.equal(verdicts.get('mock-11'), 'excluded');
  assert.equal(verdicts.get('mock-13'), 'excluded');
});
