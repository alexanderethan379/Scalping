import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandedFee, buyerFee, ebayBuyerProtectionFee, ebaySellingFees } from '../src/core/fees.ts';
import { calculateProfit, checkDeal, maxItemPrice, maxTotalBuyCost } from '../src/core/profit.ts';
import { config, withConfig } from './helpers.ts';

test('selling fee breakdown on £400', () => {
  const f = ebaySellingFees(400, config);
  assert.equal(f.finalValueFee, 39.6);
  assert.equal(f.regulatoryOperatingFee, 1.4);
  assert.equal(f.perOrderFee, 0.4);
  assert.equal(f.vat, 8.28);
  assert.equal(f.total, 49.68);
});

test('small orders use the 30p per-order fee', () => {
  assert.equal(ebaySellingFees(10, config).perOrderFee, 0.3);
  assert.equal(ebaySellingFees(10.01, config).perOrderFee, 0.4);
});

test('postage charged to the buyer is added to the fee base', () => {
  const c = withConfig((c) => (c.selling.postageChargedToBuyer = 10));
  assert.equal(ebaySellingFees(400, c).total, ebaySellingFees(410, config).total);
});

test('private seller pays no selling fees', () => {
  const c = withConfig((c) => (c.selling.sellerType = 'private'));
  assert.equal(ebaySellingFees(400, c).total, 0);
  assert.equal(calculateProfit(400, 300, c).ebayProfit, 90);
});

test('eBay Buyer Protection fee bands', () => {
  assert.equal(ebayBuyerProtectionFee(15, config), 1.15); // 0.10 + 7% of 15
  assert.equal(ebayBuyerProtectionFee(20, config), 1.5);
  assert.equal(ebayBuyerProtectionFee(285, config), 12.1);
  assert.equal(ebayBuyerProtectionFee(300, config), 12.7);
  assert.equal(ebayBuyerProtectionFee(1000, config), 26.7);
  assert.equal(ebayBuyerProtectionFee(5000, config), 86.7); // nothing above £4,000
  assert.equal(bandedFee(0, 0.1, config.buying.ebayBuyerProtection.bands), 0);
});

test('buyer fee depends on platform and seller type', () => {
  assert.equal(buyerFee({ source: 'ebay', price: 300, sellerType: 'private' }, config).amount, 12.7);
  assert.equal(buyerFee({ source: 'ebay', price: 300, sellerType: 'unknown' }, config).amount, 12.7);
  assert.equal(buyerFee({ source: 'ebay', price: 300, sellerType: 'business' }, config).amount, 0);
  assert.equal(buyerFee({ source: 'facebook', price: 300 }, config).amount, 0);
  assert.equal(buyerFee({ source: 'gumtree', price: 300 }, config).amount, 0);
  assert.equal(buyerFee({ source: 'vinted', price: 300 }, config).amount, 24.8);
  assert.equal(buyerFee({ source: 'vinted', price: 300, buyerFeeOverride: 15.7 }, config).amount, 15.7);
  const c = withConfig((c) => (c.buying.ebayBuyerProtection.assumePrivateWhenUnknown = false));
  assert.equal(buyerFee({ source: 'ebay', price: 300 }, c).amount, 0);
});

test('exactly 25% below with £30 profit is flagged; just under is not', () => {
  assert.equal(checkDeal(400, calculateProfit(400, 300, config), config).flag, 'deal');
  assert.equal(checkDeal(400, calculateProfit(400, 300.01, config), config).flag, 'no_deal');
});

test('25% below but under £30 profit is not flagged', () => {
  // £150 benchmark: fees 18.93, so buying at 112.50 leaves 8.57
  const p = calculateProfit(150, 112.5, config);
  assert.equal(checkDeal(150, p, config).flag, 'no_deal');
  assert.equal(checkDeal(150, p, config).meetsDiscount, true);
});

test('over 50% below benchmark is a possible scam, not a deal', () => {
  assert.equal(checkDeal(400, calculateProfit(400, 199, config), config).flag, 'possible_scam');
  assert.equal(checkDeal(400, calculateProfit(400, 200, config), config).flag, 'deal');
});

test('maximum total buy cost', () => {
  assert.equal(maxTotalBuyCost(400, config), 300); // discount rule binds
  assert.equal(maxTotalBuyCost(299, config), 221.74); // profit rule binds: 299 - 37.26 - 10 - 30
  assert.equal(maxTotalBuyCost(1180, config), 885);
});

test('maximum item price after postage and buyer fee', () => {
  // £300 total, £9.99 postage, private eBay seller: item + fee must fit in 290.01
  const max = maxItemPrice(300, { source: 'ebay', postage: 9.99, sellerType: 'private' }, config);
  assert.equal(max, 278.18);
  assert.ok(max + 9.99 + ebayBuyerProtectionFee(max, config) <= 300);
  assert.ok(0.01 + max + 9.99 + ebayBuyerProtectionFee(max + 0.01, config) > 300);
  assert.equal(maxItemPrice(300, { source: 'gumtree', postage: 0 }, config), 300);
});
