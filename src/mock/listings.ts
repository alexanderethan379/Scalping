import data from './listings.json' with { type: 'json' };
import type { BuyingOption, Listing, SellerType } from '../core/types.ts';

interface MockListing {
  id: string;
  title: string;
  price: number;
  postage: number;
  buyingOption: string;
  sellerType: string;
  sellerUsername: string;
  sellerFeedbackScore: number;
  sellerFeedbackPercent: number;
  hoursAgo: number;
  endsInHours?: number;
  bidCount?: number;
}

const HOUR = 3600_000;

/** Mock eBay listings with dates relative to `now`, in the shape the live API code will store. */
export function mockListings(now: Date = new Date()): Listing[] {
  return (data.listings as MockListing[]).map((m) => ({
    source: 'ebay',
    id: m.id,
    title: m.title,
    price: m.price,
    postage: m.postage,
    buyingOption: m.buyingOption as BuyingOption,
    sellerType: m.sellerType as SellerType,
    url: `https://www.ebay.co.uk/sch/i.html?_nkw=${encodeURIComponent(m.title)}`,
    sellerUsername: m.sellerUsername,
    sellerFeedbackScore: m.sellerFeedbackScore,
    sellerFeedbackPercent: m.sellerFeedbackPercent,
    listedAt: new Date(now.getTime() - m.hoursAgo * HOUR).toISOString(),
    ...(m.endsInHours !== undefined ? { endsAt: new Date(now.getTime() + m.endsInHours * HOUR).toISOString() } : {}),
    ...(m.bidCount !== undefined ? { bidCount: m.bidCount } : {}),
  }));
}
