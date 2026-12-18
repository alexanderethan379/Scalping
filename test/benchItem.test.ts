import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchTitle } from '../src/core/match/index.ts';
import { buildItem, NEW } from '../src/web/benchItem.ts';
import { DEFAULT_BENCHMARKS } from '../src/web/model.ts';

test('an AMD card added on the page uses the same id and label as the starting list, and titles match it', () => {
  const item = buildItem({ ...NEW, kind: 'amd', model: '7900', variant: 'xtx', vram: '24', price: '650' });
  assert.ok(typeof item !== 'string');
  assert.equal(item.id, 'rx-7900-xtx-24gb');
  assert.equal(item.label, 'RX 7900 XTX 24GB');
  assert.equal(item.kind === 'gpu' && item.brand, 'amd');
  const m = matchTitle('Sapphire Nitro+ AMD Radeon RX 7900 XTX 24GB', [item]);
  assert.ok(DEFAULT_BENCHMARKS.some((b) => b.id === item.id && b.label === item.label));
  assert.equal(m.status === 'matched' && m.benchmark.id, 'rx-7900-xtx-24gb');
});

test('an NVIDIA Ti Super added on the page matches the starting list id', () => {
  const item = buildItem({ ...NEW, kind: 'nvidia', model: '4070', variant: 'ti super', vram: '16', price: '' });
  assert.ok(typeof item !== 'string');
  assert.equal(item.id, 'rtx-4070-ti-super-16gb');
  assert.equal(item.label, 'RTX 4070 Ti Super 16GB');
  assert.equal(item.price, null);
  assert.ok(DEFAULT_BENCHMARKS.some((b) => b.id === item.id && b.label === item.label));
});

test('a variant from the other brand is not kept', () => {
  const item = buildItem({ ...NEW, kind: 'amd', model: '7800', variant: 'ti', vram: '16', price: '400' });
  assert.ok(typeof item !== 'string');
  assert.equal(item.id, 'rx-7800-16gb');
});
