import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Fetch } from '../src/live/ebay.ts';
import type { NewDeal } from '../src/live/plan.ts';
import { dealMessage, escapeHtml, sendAlerts } from '../src/live/telegram.ts';

const deal = (id: string, over: Partial<NewDeal> = {}): NewDeal => ({
  id,
  source: 'ebay',
  title: 'RTX 3080 10GB <FE> & box',
  benchmarkLabel: 'RTX 3080 10GB',
  price: 255,
  postage: 10,
  salePrice: 425,
  ebayProfit: 78.5,
  totalBuyCost: 275.3,
  maxItemPrice: 290,
  url: 'https://www.ebay.co.uk/itm/111?a=1&b=2',
  isAuction: false,
  ...over,
});

test('an alert gives the profit, cost, most to pay and link, with the title escaped', () => {
  const m = dealMessage(deal('a'), new Date('2026-12-16T12:00:00Z'));
  assert.equal(
    m,
    [
      '<b>£78.50 profit</b> · RTX 3080 10GB',
      'RTX 3080 10GB &lt;FE&gt; &amp; box',
      'eBay: £255.00 + £10.00 postage (total £275.30)',
      'Resells for about £425.00. Most to pay: £290.00',
      '<a href="https://www.ebay.co.uk/itm/111?a=1&amp;b=2">Open listing</a>',
    ].join('\n'),
  );
  assert.equal(escapeHtml('"<a>"'), '&quot;&lt;a&gt;&quot;');
});

test('an auction alert says when it ends and the bids so far', () => {
  const m = dealMessage(deal('a', { isAuction: true, endsAt: '2026-12-16T14:30:00Z', bidCount: 3, source: 'ebay' }), new Date('2026-12-16T12:00:00Z'));
  assert.ok(m.includes('eBay auction: £255.00'));
  assert.ok(m.includes('Most to bid: £290.00'));
  assert.ok(m.includes('Ends in 2h 30m, 3 bids so far'));
});

test('at most maxPerRun deal messages, then one line for the rest; all count as sent', async () => {
  const texts: string[] = [];
  const fetch: Fetch = async (url, init) => {
    assert.ok(url.startsWith('https://api.telegram.org/botTOKEN/sendMessage'));
    texts.push(JSON.parse(init!.body!).text);
    return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }), text: async () => '' };
  };
  const deals = ['a', 'b', 'c', 'd'].map((id) => deal(id));
  const r = await sendAlerts('TOKEN', '42', deals, { maxPerRun: 2, dashboardUrl: 'https://example.com/d', now: new Date() }, fetch);
  assert.deepEqual(r.sent, ['a', 'b', 'c', 'd']);
  assert.equal(texts.length, 3);
  assert.equal(texts[2], '…and 2 more new deals. <a href="https://example.com/d">Open the dashboard</a>');
});

test('a failed message is reported without the bot token, and is not marked as sent', async () => {
  const fetch: Fetch = async () => ({ ok: false, status: 403, json: async () => ({ ok: false, description: 'Forbidden: bot was blocked by the user' }), text: async () => '' });
  const r = await sendAlerts('SECRET123', '42', [deal('a')], { maxPerRun: 10, now: new Date() }, fetch);
  assert.deepEqual(r.sent, []);
  assert.equal(r.errors.length, 1);
  assert.ok(!r.errors[0]!.includes('SECRET123'));
  assert.match(r.errors[0]!, /blocked by the user/);
});
