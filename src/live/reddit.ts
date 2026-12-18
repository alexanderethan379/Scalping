/**
 * r/HardwareSwapUK through Reddit's official API (OAuth, application-only). Reads the newest posts and turns
 * each graphics card or RAM kit with a clear price into a listing. Never posts, comments or messages anyone.
 *
 * Needs REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET from an app registered at https://www.reddit.com/prefs/apps
 * (Reddit must approve new apps). REDDIT_USER_AGENT is optional.
 */
import type { Listing } from '../core/types.ts';
import { looksLikeGpu } from '../core/match/gpu.ts';
import { looksLikeRam } from '../core/match/ram.ts';
import { normalise } from '../core/match/text.ts';
import type { Fetch } from './ebay.ts';

export const SUBREDDIT = 'HardwareSwapUK';
export const DEFAULT_USER_AGENT = 'script:uk-deal-finder:v0.3 (read-only deal scanner)';

export async function getRedditToken(clientId: string, clientSecret: string, userAgent: string, fetch: Fetch): Promise<string> {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': userAgent },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) {
    throw new Error(`Reddit sign-in failed (${res.status}). Check REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET, and that Reddit has approved the app.`);
  }
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new Error('Reddit sign-in returned no token');
  return body.access_token;
}

export interface RedditPost {
  id: string;
  title: string;
  selftext?: string;
  permalink?: string;
  author?: string;
  created_utc?: number;
  link_flair_text?: string | null;
  removed_by_category?: string | null;
  over_18?: boolean;
}

export async function newPosts(token: string, userAgent: string, fetch: Fetch, limit = 100): Promise<RedditPost[]> {
  const res = await fetch(`https://oauth.reddit.com/r/${SUBREDDIT}/new?limit=${limit}&raw_json=1`, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': userAgent },
  });
  if (!res.ok) throw new Error(`Reddit r/${SUBREDDIT} read failed (${res.status})`);
  const body = (await res.json()) as { data?: { children?: { data: RedditPost }[] } };
  return (body.data?.children ?? []).map((c) => c.data);
}

const CLOSED = /\b(sold|closed|bought|complete|completed|expired|pending)\b/i;
const PRICE = /£\s?(\d{1,4}(?:,\d{3})?(?:\.\d{1,2})?)(?![\d])|(?<![\w.])(\d{2,4}(?:\.\d{1,2})?)\s?(?:£|gbp|quid)\b/gi;
const POSTAGE_INCLUDED = /\b(shipped|delivered|posted|inc(?:l|luding)?\.? (?:p&p|pp|postage|shipping|delivery)|free (?:postage|shipping|delivery))\b/i;
const COLLECTION_ONLY = /\bcollection only\b/i;

/** The "have" part of a title: "[UK-Leeds] [H] RTX 3080, 32GB DDR4 [W] PayPal" gives "RTX 3080, 32GB DDR4". */
export function havePart(title: string): string | undefined {
  const h = /\[\s*h\s*\]\s*(.*?)\s*(?:\[\s*w\s*\]|$)/i.exec(title);
  if (h) return h[1]!.trim() || undefined;
  if (/\[\s*(?:selling|fs|sg)\s*\]/i.test(title)) return title.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim() || undefined;
  return undefined;
}

/** The "want" part, to tell a sale (wants money) from a swap or a buying post. */
export function wantPart(title: string): string {
  return /\[\s*w\s*\]\s*(.*)$/i.exec(title)?.[1]?.trim() ?? '';
}

function prices(line: string): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(PRICE)) {
    const n = Number((m[1] ?? m[2])!.replace(/,/g, ''));
    if (n >= 10 && n <= 5000) out.push(n);
  }
  return out;
}

/** Model numbers and DDR words that tie a body line to an item: "3080", "7900", "ddr5", "32 gb". */
function keys(item: string): string[] {
  const words = normalise(item).trim().split(' ');
  const out = words.filter((w) => /^\d{4}$/.test(w));
  words.forEach((w, i) => {
    if (w === 'ddr' && /^\d$/.test(words[i + 1] ?? '')) out.push(`ddr ${words[i + 1]}`);
    if (/^\d{1,3}$/.test(w) && words[i + 1] === 'gb') out.push(`${w} gb`);
  });
  return out;
}

function lineMentions(line: string, k: string[]): boolean {
  const n = normalise(line);
  return k.length > 0 && k.every((x) => n.includes(` ${x} `));
}

export interface RedditResult {
  listings: Listing[];
  /** Items skipped because no single price could be tied to them. */
  unpriced: number;
}

/** Turns posts into listings, one per item with a price we can be sure of. Swaps, buying posts and sold posts are skipped. */
export function postsToListings(posts: readonly RedditPost[]): RedditResult {
  const listings: Listing[] = [];
  let unpriced = 0;
  for (const p of posts) {
    if (p.removed_by_category || p.over_18) continue;
    if (CLOSED.test(p.link_flair_text ?? '') || /\[\s*(?:sold|closed)\s*\]/i.test(p.title)) continue;
    const have = havePart(p.title);
    if (!have) continue;
    const want = wantPart(p.title);
    if (want && !/paypal|cash|bank|money|£|pp\b|g&s|ff\b/i.test(want)) continue;

    const items = have.split(/\s*(?:,|\+|;|\||&|\/| and | plus )\s*/i).map((s) => s.trim()).filter((s) => s.length > 2);
    const body = (p.selftext ?? '').replace(/[*_~`>#]/g, ' ');
    const lines = body.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const bodyPrices = [...new Set(prices(body))];
    const titlePrices = [...new Set(prices(want))];

    items.forEach((item, i) => {
      const n = normalise(item);
      if (!looksLikeGpu(n) && !looksLikeRam(n)) return; // a CPU, monitor or other part the finder doesn't price
      const k = keys(item);
      if (k.length === 0) return;
      let price: number | undefined;
      let detail = item;
      const hits = lines.filter((l) => lineMentions(l, k) && prices(l).length > 0);
      if (hits.length === 1 && new Set(prices(hits[0]!)).size === 1) {
        price = prices(hits[0]!)[0];
        detail = hits[0]!.replace(PRICE, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–•:]+|[\s\-–•:]+$/g, '').trim();
      } else if (items.length === 1 && bodyPrices.length === 1) {
        price = bodyPrices[0];
      } else if (items.length === 1 && bodyPrices.length === 0 && titlePrices.length === 1) {
        price = titlePrices[0];
      }
      if (price === undefined) {
        unpriced++;
        return;
      }
      const context = hits[0] ?? body;
      const included = POSTAGE_INCLUDED.test(context) || POSTAGE_INCLUDED.test(p.title);
      listings.push({
        source: 'reddit',
        id: `reddit-${p.id}-${i + 1}`,
        // The body line usually carries the memory size and model the title leaves out.
        title: detail.length > item.length ? detail : item,
        price,
        postage: 0,
        ...(included || COLLECTION_ONLY.test(context) ? {} : { postageUnknown: true }),
        buyingOption: 'FIXED_PRICE',
        sellerType: 'private',
        ...(p.permalink ? { url: `https://www.reddit.com${p.permalink}` } : {}),
        ...(p.author ? { sellerUsername: p.author } : {}),
        ...(p.created_utc ? { listedAt: new Date(p.created_utc * 1000).toISOString() } : {}),
      });
    });
  }
  return { listings, unpriced };
}
