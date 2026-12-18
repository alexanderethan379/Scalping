import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDb, saveDoc, toJsonBody, type Db } from '../src/web/store.ts';

const live = (db: Db) => ({ db, mode: 'live' as const });

test('a save in a view without the page storage is refused, never reported as saved', async () => {
  const db = new MemoryDb();
  const r = await saveDoc({ db, mode: 'memory' }, (d) => d.doc('settings/config').set({ a: 1 }));
  assert.equal(r.ok, false);
  assert.equal((await db.doc('settings/config').get()).exists, false);
});

test('a live save writes the document', async () => {
  const db = new MemoryDb();
  const r = await saveDoc(live(db), (d) => d.doc('settings/config').set({ config: { x: 1 } }));
  assert.deepEqual(r, { ok: true });
  assert.deepEqual((await db.doc('settings/config').get()).data(), { config: { x: 1 } });
});

test('a refused write says why instead of failing silently', async () => {
  const r = await saveDoc(live(new MemoryDb()), () => Promise.reject({ code: 'invalid_argument', message: 'no' }));
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.message : '', /isn't allowed/);
});

test('a passing outage is retried once', async () => {
  let calls = 0;
  const r = await saveDoc(live(new MemoryDb()), async () => {
    calls++;
    if (calls === 1) throw { code: 'unavailable', message: 'blip' };
  });
  assert.deepEqual(r, { ok: true });
  assert.equal(calls, 2);
});

test('a write that never answers is reported, not left hanging', async () => {
  const r = await saveDoc(live(new MemoryDb()), () => new Promise(() => {}), 20);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.message : '', /did not answer/);
});

test('bodies are plain JSON: undefined fields dropped, NaN becomes null', () => {
  assert.deepEqual(toJsonBody({ a: 1, b: undefined, c: NaN, d: [{ e: undefined, f: 2 }] }), { a: 1, c: null, d: [{ f: 2 }] });
});
