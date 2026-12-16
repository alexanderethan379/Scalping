import { roundPence } from './money.ts';
import type { Config, FeeBand, Listing, SimpleFee } from './types.ts';

export interface SellingFeeBreakdown {
  feeBase: number;
  finalValueFee: number;
  regulatoryOperatingFee: number;
  perOrderFee: number;
  vat: number;
  total: number;
}

/**
 * eBay UK selling fees on a resale:
 * (base x FVF + base x regulatory fee + per-order fee) x (1 + VAT),
 * where base is the sale price plus any postage you charge the buyer.
 */
export function ebaySellingFees(salePrice: number, config: Config): SellingFeeBreakdown {
  const s = config.selling;
  const feeBase = salePrice + s.postageChargedToBuyer;
  if (s.sellerType === 'private') {
    return { feeBase, finalValueFee: 0, regulatoryOperatingFee: 0, perOrderFee: 0, vat: 0, total: 0 };
  }
  const finalValueFee = feeBase * s.finalValueFeeRate;
  const regulatoryOperatingFee = feeBase * s.regulatoryOperatingFeeRate;
  const perOrderFee = feeBase <= s.smallOrderThreshold ? s.perOrderFeeSmallOrder : s.perOrderFee;
  const net = finalValueFee + regulatoryOperatingFee + perOrderFee;
  const vat = net * s.vatRate;
  return {
    feeBase,
    finalValueFee: roundPence(finalValueFee),
    regulatoryOperatingFee: roundPence(regulatoryOperatingFee),
    perOrderFee,
    vat: roundPence(vat),
    total: roundPence(net + vat),
  };
}

/** Banded fee: fixed + each band's rate on the slice of price inside it. */
export function bandedFee(price: number, fixed: number, bands: FeeBand[]): number {
  if (price <= 0) return 0;
  let fee = fixed;
  let lower = 0;
  for (const band of bands) {
    if (price <= lower) break;
    const slice = Math.min(price, band.upTo) - lower;
    fee += slice * band.rate;
    lower = band.upTo;
  }
  return roundPence(fee);
}

/** eBay UK Buyer Protection fee, paid by you on items from UK private sellers. */
export function ebayBuyerProtectionFee(itemPrice: number, config: Config): number {
  const bp = config.buying.ebayBuyerProtection;
  return bandedFee(itemPrice, bp.fixed, bp.bands);
}

function simpleFee(price: number, fee: SimpleFee): number {
  if (price <= 0 || (fee.fixed === 0 && fee.rate === 0)) return 0;
  return roundPence(fee.fixed + price * fee.rate);
}

export interface BuyerFee {
  amount: number;
  label: string;
}

/** The fee you pay on top of the item price when buying, by platform. */
export function buyerFee(
  listing: Pick<Listing, 'source' | 'price' | 'sellerType' | 'buyerFeeOverride'>,
  config: Config,
): BuyerFee {
  if (listing.buyerFeeOverride !== undefined) {
    return { amount: roundPence(listing.buyerFeeOverride), label: 'Buyer fee (entered)' };
  }
  const b = config.buying;
  switch (listing.source) {
    case 'ebay': {
      const seller = listing.sellerType ?? 'unknown';
      const isPrivate =
        seller === 'private' || (seller === 'unknown' && b.ebayBuyerProtection.assumePrivateWhenUnknown);
      if (!isPrivate) return { amount: 0, label: 'No Buyer Protection fee (business seller)' };
      const label =
        seller === 'unknown'
          ? 'eBay Buyer Protection fee (seller type unknown, assumed private)'
          : 'eBay Buyer Protection fee (private seller)';
      return { amount: ebayBuyerProtectionFee(listing.price, config), label };
    }
    case 'vinted':
      return { amount: simpleFee(listing.price, b.vintedBuyerFee), label: 'Vinted buyer fee (estimate)' };
    case 'facebook':
      return { amount: simpleFee(listing.price, b.facebookBuyerFee), label: 'Facebook buyer fee' };
    case 'gumtree':
      return { amount: simpleFee(listing.price, b.gumtreeBuyerFee), label: 'Gumtree buyer fee' };
    case 'reddit':
    case 'ocuk':
      return { amount: 0, label: 'No buyer fee (pay with PayPal Goods & Services for protection)' };
    case 'cex':
    case 'backmarket':
      return { amount: 0, label: 'No buyer fee (shop price)' };
    default:
      return { amount: 0, label: 'No buyer fee' };
  }
}
