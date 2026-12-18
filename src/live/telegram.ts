/**
 * Telegram deal alerts through the official Bot API. Sends messages to one chat only: yours.
 *
 * Needs TELEGRAM_BOT_TOKEN (from @BotFather). The chat comes from TELEGRAM_CHAT_ID, or else from the
 * saved meta/telegram document, or else from the most recent private chat that sent the bot /start.
 */
import { formatGbp } from '../core/money.ts';
import type { Fetch } from './ebay.ts';
import type { NewDeal } from './plan.ts';

const API = 'https://api.telegram.org';

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function call(token: string, method: string, body: Record<string, unknown>, fetch: Fetch): Promise<unknown> {
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  // Never include the token in an error: it is part of the URL.
  if (!res.ok || !json.ok) throw new Error(`Telegram ${method} failed (${res.status}): ${json.description ?? 'no detail'}`);
  return json.result;
}

/** The private chat that most recently sent the bot /start, if any. */
export async function findChatId(token: string, fetch: Fetch): Promise<string | undefined> {
  const updates = (await call(token, 'getUpdates', { allowed_updates: ['message'] }, fetch)) as {
    message?: { text?: string; chat?: { id: number; type: string } };
  }[];
  const starts = updates.filter((u) => u.message?.chat?.type === 'private' && u.message.text?.trim().startsWith('/start'));
  const last = starts.at(-1)?.message?.chat?.id;
  return last === undefined ? undefined : String(last);
}

const timeLeft = (endsAt: string, now: Date) => {
  const mins = Math.round((new Date(endsAt).getTime() - now.getTime()) / 60000);
  if (mins < 0) return 'ended';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return h < 48 ? `${h}h ${mins % 60}m` : `${Math.floor(h / 24)} days`;
};

const SOURCE_NAMES: Record<string, string> = { ebay: 'eBay', reddit: 'r/HardwareSwapUK' };

/** One alert, e.g. "£78 profit · RTX 3080 10GB" with the price, the most to pay and the link. */
export function dealMessage(d: NewDeal, now: Date): string {
  const lines = [
    `<b>${formatGbp(d.ebayProfit)} profit</b> · ${escapeHtml(d.benchmarkLabel)}`,
    escapeHtml(d.title),
    `${SOURCE_NAMES[d.source] ?? d.source}${d.isAuction ? ' auction' : ''}: ${formatGbp(d.price)}${d.postage ? ` + ${formatGbp(d.postage)} postage` : ''} (total ${formatGbp(d.totalBuyCost)})`,
    `Resells for about ${formatGbp(d.salePrice)}. Most to ${d.isAuction ? 'bid' : 'pay'}: ${formatGbp(d.maxItemPrice)}`,
  ];
  if (d.isAuction && d.endsAt) lines.push(`Ends in ${timeLeft(d.endsAt, now)}${d.bidCount !== undefined ? `, ${d.bidCount} bids so far` : ''}`);
  if (d.url) lines.push(`<a href="${escapeHtml(d.url)}">Open listing</a>`);
  return lines.join('\n');
}

export interface AlertResult {
  sent: string[];
  errors: string[];
}

/**
 * Sends the best new deals, at most maxPerRun, then one line for the rest. Every deal counted in a message
 * is returned in sent, so it isn't sent again next hour.
 */
export async function sendAlerts(
  token: string,
  chatId: string,
  deals: readonly NewDeal[],
  opts: { maxPerRun: number; dashboardUrl?: string; now: Date },
  fetch: Fetch,
): Promise<AlertResult> {
  const sent: string[] = [];
  const errors: string[] = [];
  const top = deals.slice(0, opts.maxPerRun);
  for (const d of top) {
    try {
      await call(token, 'sendMessage', { chat_id: chatId, text: dealMessage(d, opts.now), parse_mode: 'HTML', disable_web_page_preview: true }, fetch);
      sent.push(d.id);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  const rest = deals.slice(opts.maxPerRun);
  if (rest.length > 0) {
    const link = opts.dashboardUrl ? ` <a href="${escapeHtml(opts.dashboardUrl)}">Open the dashboard</a>` : '';
    try {
      await call(token, 'sendMessage', { chat_id: chatId, text: `…and ${rest.length} more new deals.${link}`, parse_mode: 'HTML', disable_web_page_preview: true }, fetch);
      sent.push(...rest.map((d) => d.id));
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return { sent, errors };
}
