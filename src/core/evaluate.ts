import { benchmarkAge } from './benchmarks.ts';
import { buyerFee } from './fees.ts';
import { matchTitle, type MatchResult } from './match/index.ts';
import { roundPence } from './money.ts';
import { calculateProfit, checkDeal, maxItemPrice, maxTotalBuyCost } from './profit.ts';
import type { Benchmark, Config, Listing } from './types.ts';

export type Verdict =
  | 'deal'
  | 'possible_scam'
  | 'no_deal'
  | 'needs_benchmark'
  | 'check_manually'
  | 'excluded'
  | 'not_tracked';

export const VERDICT_LABELS: Record<Verdict, string> = {
  deal: 'Deal',
  possible_scam: 'Possible scam',
  no_deal: 'Not a deal',
  needs_benchmark: 'Needs benchmark',
  check_manually: 'Check manually',
  excluded: 'Excluded',
  not_tracked: 'Not tracked',
};

export interface Evaluation {
  listing: Listing;
  verdict: Verdict;
  match: MatchResult;
  benchmark?: Benchmark & { ageDays: number | null; stale: boolean };
  isAuction: boolean;
  buyerFee: number;
  buyerFeeLabel: string;
  totalBuyCost: number;
  salePrice?: number;
  fees?: number;
  ebayProfit?: number;
  localProfit?: number;
  discount?: number;
  /** Most you should pay in total, postage and buyer fee included. */
  maxTotalBuyCost?: number;
  /** Most you should pay (or bid) for the item itself, given this listing's postage and buyer fee. */
  maxItemPrice?: number;
  reasons: string[];
  warnings: string[];
}

const isForParts = (l: Listing) => l.condition?.trim().toLowerCase() === 'for parts or not working';

export function evaluateListing(
  listing: Listing,
  catalogue: readonly Benchmark[],
  config: Config,
  now: Date = new Date(),
): Evaluation {
  const fee = buyerFee(listing, config);
  const totalBuyCost = roundPence(listing.price + listing.postage + fee.amount);
  const isAuction = listing.buyingOption === 'AUCTION';
  const warnings: string[] = [];
  if (isAuction) warnings.push('Auction: the current bid is not the final price');
  if (listing.postageUnknown) {
    warnings.push(
      listing.source === 'ebay'
        ? 'eBay shows no postage price (collection only, or worked out at checkout): counted as £0'
        : 'Post does not say postage is included: counted as £0, so ask the seller',
    );
  }

  // eBay's own condition beats the title: sellers of faulty cards often leave the fault out of the title.
  const match: MatchResult = isForParts(listing)
    ? { status: 'excluded', reason: `Excluded: eBay condition is "${listing.condition}"` }
    : matchTitle(listing.title, catalogue);
  const base = { listing, match, isAuction, buyerFee: fee.amount, buyerFeeLabel: fee.label, totalBuyCost, warnings };

  if (match.status === 'excluded') return { ...base, verdict: 'excluded', reasons: [match.reason] };
  if (match.status === 'not_tracked') return { ...base, verdict: 'not_tracked', reasons: [match.reason] };
  if (match.status === 'check_manually') {
    return { ...base, verdict: 'check_manually', reasons: match.reasons, warnings: [...warnings, ...match.notes] };
  }

  const age = benchmarkAge(match.benchmark, now, config.benchmarkMaxAgeDays);
  const benchmark = { ...match.benchmark, ageDays: age.ageDays, stale: age.stale };
  warnings.push(...match.notes);

  // Never score an item with a blank benchmark.
  if (benchmark.price === null) {
    return { ...base, benchmark, verdict: 'needs_benchmark', reasons: [`${benchmark.label} has no benchmark price yet`] };
  }
  if (age.warning) warnings.push(age.warning);

  const salePrice = benchmark.price;
  const profit = calculateProfit(salePrice, totalBuyCost, config);
  let deal = checkDeal(salePrice, profit, config);
  // An auction's current bid is often far below value early on. That is normal, not a scam signal,
  // so judge it on the deal rules and say why.
  if (isAuction && deal.flag === 'possible_scam') {
    deal = { ...deal, flag: deal.meetsDiscount && deal.meetsProfit ? 'deal' : 'no_deal' };
    warnings.push('Current bid is over 50% below benchmark; not marked as a possible scam because bidding is still open');
  }
  const maxTotal = maxTotalBuyCost(salePrice, config);
  const maxItem = maxItemPrice(maxTotal, listing, config);

  const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
  const reasons: string[] = [];
  if (deal.flag === 'possible_scam') {
    reasons.push(`${pct(deal.discount)} below benchmark, more than ${pct(config.dealRules.scamDiscount)}: too cheap to trust`);
  } else {
    reasons.push(
      `${pct(deal.discount)} below benchmark (needs ${pct(config.dealRules.minDiscount)})${deal.meetsDiscount ? '' : ': not enough'}`,
      `eBay profit £${profit.ebayProfit.toFixed(2)} (needs £${config.dealRules.minEbayProfit})${deal.meetsProfit ? '' : ': not enough'}`,
    );
  }

  return {
    ...base,
    benchmark,
    verdict: deal.flag,
    salePrice,
    fees: profit.fees,
    ebayProfit: profit.ebayProfit,
    localProfit: profit.localProfit,
    discount: deal.discount,
    maxTotalBuyCost: maxTotal,
    maxItemPrice: maxItem,
    reasons,
    warnings,
  };
}
