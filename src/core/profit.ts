import { ebaySellingFees, buyerFee } from './fees.ts';
import { floorPence, roundPence } from './money.ts';
import type { Config, Listing } from './types.ts';

export interface ProfitResult {
  salePrice: number;
  totalBuyCost: number;
  fees: number;
  outboundPostage: number;
  ebayProfit: number;
  localProfit: number;
}

/**
 * eBay profit = sale - fees - outbound postage - total buy cost
 * local profit = sale - total buy cost
 */
export function calculateProfit(salePrice: number, totalBuyCost: number, config: Config): ProfitResult {
  const fees = ebaySellingFees(salePrice, config).total;
  const outboundPostage = config.selling.outboundPostage;
  return {
    salePrice,
    totalBuyCost: roundPence(totalBuyCost),
    fees,
    outboundPostage,
    ebayProfit: roundPence(salePrice - fees - outboundPostage - totalBuyCost),
    localProfit: roundPence(salePrice - totalBuyCost),
  };
}

/** Fraction below benchmark. 0.25 means 25% below. */
export function discountBelow(benchmark: number, totalBuyCost: number): number {
  return roundTo((benchmark - totalBuyCost) / benchmark, 6);
}

function roundTo(value: number, places: number): number {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}

export type DealFlag = 'deal' | 'possible_scam' | 'no_deal';

export interface DealCheck {
  flag: DealFlag;
  discount: number;
  meetsDiscount: boolean;
  meetsProfit: boolean;
}

/**
 * Deal if total buy cost is at least minDiscount below benchmark AND eBay profit >= minEbayProfit.
 * More than scamDiscount below benchmark is a possible scam, never a deal.
 */
export function checkDeal(benchmark: number, profit: ProfitResult, config: Config): DealCheck {
  const r = config.dealRules;
  const discount = discountBelow(benchmark, profit.totalBuyCost);
  const meetsDiscount = discount >= r.minDiscount;
  const meetsProfit = profit.ebayProfit >= r.minEbayProfit;
  if (discount > r.scamDiscount) return { flag: 'possible_scam', discount, meetsDiscount, meetsProfit };
  const flag = meetsDiscount && meetsProfit ? 'deal' : 'no_deal';
  return { flag, discount, meetsDiscount, meetsProfit };
}

/**
 * The most you should pay in total (item + postage + buyer fees) and still be flagged:
 * the lower of the discount ceiling and the price that leaves the minimum eBay profit.
 */
export function maxTotalBuyCost(salePrice: number, config: Config): number {
  const r = config.dealRules;
  const fees = ebaySellingFees(salePrice, config).total;
  const byDiscount = salePrice * (1 - r.minDiscount);
  const byProfit = salePrice - fees - config.selling.outboundPostage - r.minEbayProfit;
  return Math.max(0, floorPence(Math.min(byDiscount, byProfit)));
}

/**
 * The highest item price (or bid) that keeps total buy cost within maxTotal,
 * after this listing's postage and buyer fee. Found by searching in pence.
 */
export function maxItemPrice(
  maxTotal: number,
  listing: Pick<Listing, 'source' | 'postage' | 'sellerType' | 'buyerFeeOverride'>,
  config: Config,
): number {
  const total = (price: number) =>
    price + listing.postage + buyerFee({ ...listing, price }, config).amount;
  let lo = 0;
  let hi = Math.round(maxTotal * 100);
  if (total(0) > maxTotal) return 0;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (roundPence(total(mid / 100)) <= maxTotal) lo = mid;
    else hi = mid - 1;
  }
  return lo / 100;
}
