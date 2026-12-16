/**
 * Quick verdict from the command line:
 *   npm run check -- "RTX 3080 10GB Founders Edition" 285 9.99 [ebay|facebook|gumtree|vinted|reddit|cex|ocuk|backmarket] [auction]
 */
import { loadBenchmarks, loadConfig } from '../core/config.ts';
import { evaluateListing, VERDICT_LABELS } from '../core/evaluate.ts';
import { formatGbp } from '../core/money.ts';
import type { Listing, Source } from '../core/types.ts';

const [title, price, postage = '0', source = 'ebay', mode] = process.argv.slice(2);
if (!title || price === undefined) {
  console.error('Usage: npm run check -- "<title>" <price> [postage] [ebay|facebook|gumtree|vinted|reddit|cex|ocuk|backmarket] [auction]');
  process.exit(1);
}

const config = loadConfig();
const { items } = loadBenchmarks();
const listing: Listing = {
  source: source as Source,
  title,
  price: Number(price),
  postage: Number(postage),
  buyingOption: mode === 'auction' ? 'AUCTION' : 'FIXED_PRICE',
};
const e = evaluateListing(listing, items, config);

console.log(`\n${title}`);
console.log(`Verdict:          ${VERDICT_LABELS[e.verdict]}`);
if (e.benchmark) console.log(`Matched:          ${e.benchmark.label}${e.benchmark.price !== null ? ` (benchmark ${formatGbp(e.benchmark.price)})` : ''}`);
console.log(`${e.buyerFeeLabel}: ${formatGbp(e.buyerFee)}`);
console.log(`Total buy cost:   ${formatGbp(e.totalBuyCost)}`);
if (e.fees !== undefined) {
  console.log(`eBay fees:        ${formatGbp(e.fees)}`);
  console.log(`eBay profit:      ${formatGbp(e.ebayProfit!)}`);
  console.log(`Local profit:     ${formatGbp(e.localProfit!)}`);
  console.log(`Max total cost:   ${formatGbp(e.maxTotalBuyCost!)}`);
  console.log(`Max ${e.isAuction ? 'bid' : 'price'}:        ${formatGbp(e.maxItemPrice!)} (with this postage and buyer fee)`);
}
for (const r of e.reasons) console.log(`  - ${r}`);
for (const w of e.warnings) console.log(`  ! ${w}`);
console.log('');
