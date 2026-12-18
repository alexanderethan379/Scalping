import type { Listing } from '../core/types.ts';

export const EBAY_API = 'https://api.ebay.com';
const SCOPE = 'https://api.ebay.com/oauth/api_scope';

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export class EbayError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** App token from the OAuth client credentials grant. Valid for about 2 hours. */
export async function getAppToken(clientId: string, clientSecret: string, fetch: Fetch): Promise<string> {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(`${EBAY_API}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=client_credentials&scope=${encodeURIComponent(SCOPE)}`,
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new EbayError(`eBay sign-in failed (${res.status}). Check EBAY_CLIENT_ID and EBAY_CLIENT_SECRET. ${detail}`, res.status);
  }
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new EbayError('eBay sign-in returned no token', res.status);
  return body.access_token;
}

export interface Search {
  q: string;
  categoryId: string;
  minPrice: number;
  maxPrice: number;
}

export interface SearchOptions {
  /** Default both. */
  buyingOptions?: ('FIXED_PRICE' | 'AUCTION')[];
  /** Default newlyListed. bestMatch sends no sort, which is eBay's own relevance order. */
  sort?: 'newlyListed' | 'endingSoonest' | 'bestMatch';
  /** e.g. USED, to price used cards only. */
  conditions?: ('NEW' | 'USED')[];
}

export function searchUrl(s: Search, limit: number, opts: SearchOptions = {}): string {
  const filter = [
    `buyingOptions:{${(opts.buyingOptions ?? ['FIXED_PRICE', 'AUCTION']).join('|')}}`,
    'itemLocationCountry:GB',
    'deliveryCountry:GB',
    `price:[${s.minPrice}..${s.maxPrice}]`,
    'priceCurrency:GBP',
    ...(opts.conditions ? [`conditions:{${opts.conditions.join('|')}}`] : []),
  ].join(',');
  const sort = opts.sort ?? 'newlyListed';
  const params = new URLSearchParams({ q: s.q, category_ids: s.categoryId, filter, ...(sort === 'bestMatch' ? {} : { sort }), limit: String(limit) });
  return `${EBAY_API}/buy/browse/v1/item_summary/search?${params}`;
}

export interface ItemSummary {
  itemId: string;
  title: string;
  price?: { value: string; currency: string };
  currentBidPrice?: { value: string; currency: string };
  bidCount?: number;
  buyingOptions?: string[];
  itemWebUrl?: string;
  itemCreationDate?: string;
  itemEndDate?: string;
  condition?: string;
  seller?: { username?: string; feedbackPercentage?: string; feedbackScore?: number; sellerAccountType?: string };
  shippingOptions?: { shippingCostType?: string; shippingCost?: { value: string; currency: string } }[];
}

export async function searchItems(
  token: string,
  s: Search,
  limit: number,
  fetch: Fetch,
  opts: SearchOptions = {},
): Promise<ItemSummary[]> {
  const res = await fetch(searchUrl(s, limit, opts), {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
      'X-EBAY-C-ENDUSERCTX': 'contextualLocation=country%3DGB',
    },
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new EbayError(`eBay search "${s.q}" failed (${res.status}). ${detail}`, res.status);
  }
  const body = (await res.json()) as { itemSummaries?: ItemSummary[] };
  return body.itemSummaries ?? [];
}

const money = (m?: { value: string; currency: string }) => (m && m.currency === 'GBP' ? Number(m.value) : undefined);

/** One eBay search result in the shape the calculator and the website use. */
export function toListing(item: ItemSummary): Listing | undefined {
  const isAuction = item.buyingOptions?.includes('AUCTION') ?? false;
  const price = isAuction ? (money(item.currentBidPrice) ?? money(item.price)) : money(item.price);
  if (price === undefined || !Number.isFinite(price)) return undefined;

  const costs = (item.shippingOptions ?? []).map((o) => money(o.shippingCost)).filter((n): n is number => n !== undefined);
  const postage = costs.length > 0 ? Math.min(...costs) : 0;
  const type = item.seller?.sellerAccountType;
  const pct = Number(item.seller?.feedbackPercentage);

  return {
    source: 'ebay',
    id: item.itemId,
    title: item.title,
    price,
    postage,
    ...(costs.length === 0 ? { postageUnknown: true } : {}),
    buyingOption: isAuction ? 'AUCTION' : 'FIXED_PRICE',
    sellerType: type === 'BUSINESS' ? 'business' : type === 'INDIVIDUAL' ? 'private' : 'unknown',
    ...(item.itemWebUrl ? { url: item.itemWebUrl } : {}),
    ...(item.seller?.username ? { sellerUsername: item.seller.username } : {}),
    ...(item.seller?.feedbackScore !== undefined ? { sellerFeedbackScore: item.seller.feedbackScore } : {}),
    ...(Number.isFinite(pct) ? { sellerFeedbackPercent: pct } : {}),
    ...(item.itemCreationDate ? { listedAt: item.itemCreationDate } : {}),
    ...(isAuction && item.itemEndDate ? { endsAt: item.itemEndDate } : {}),
    ...(isAuction ? { bidCount: item.bidCount ?? 0 } : {}),
    ...(item.condition ? { condition: item.condition } : {}),
  };
}
