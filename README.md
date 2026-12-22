# UK deal finder for used GPUs and RAM

Flags used graphics cards and RAM in the UK that you can buy and resell at a profit after eBay fees.
It never buys, bids or messages sellers. Every purchase is yours to make.

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 | Profit calculator, title matching, tests | Done |
| 2 | Private dashboard website with mock data, manual checker, bought/sold log, trading allowance | Done |
| 3 | Live eBay Browse API (EBAY_GB), hourly | Done |
| 3b | Every GPU and RAM kit that can make a profit, r/HardwareSwapUK | Built; Reddit waits for keys |
| 4 | Telegram alerts for new deals, no repeats | Built; waits for a bot token |

## The dashboard

The dashboard is a private page on claude.ai, so there is nothing to install or run:
https://claude.ai/artifact/GEBC8SD6xmuJwPSGoYizEa

It saves the bought and sold log, benchmarks and settings in the page's own private storage.
Listings are written into the same storage (mock listings for now; live eBay listings from phase 3).

To rebuild it after changing the code: `npm run build:web`, then republish `dist/web/index.html` and `dist/web/app.js`.
The page code is in `src/web/` and reuses `src/core/` unchanged.

## Developer setup

Needs Node 22.18 or newer (it runs TypeScript directly, with no build step).

```sh
npm install
npm test
```

Run a scan locally (needs the eBay keys in `.env`; it only writes a plan, nothing is stored):

```sh
node src/live/scan.ts --out scan-out
```

Re-estimate benchmark prices from what used items are listed for on eBay now (prints only, unless `--write`):

```sh
npm run estimate
npm run estimate -- --write --only rtx-4070-12gb
```

Check a listing from the command line:

```sh
npm run check -- "RTX 3080 10GB Founders Edition" 285 9.99
npm run check -- "RTX 3070 8GB" 150 0 facebook
npm run check -- "RTX 3090 24GB" 600 12 ebay auction
```

## What the scan looks for

Every benchmark item with a price gets an eBay search, so the scan covers whatever is in `config/benchmarks.json`:

- NVIDIA RTX 20, 30, 40 and 50 series, every Ti/Super and memory size.
- AMD Radeon RX 6000, 7000 and 9000 series, every XT/XTX/GRE and memory size.
- DDR4 and DDR5 desktop kits (2x8 up to 2x48GB) and laptop SO-DIMM kits.

A blank price means the item is matched but not searched or scored. When a search's newest 100 results are all
used up, a second search fetches the auctions ending soonest, so week-old auctions near the end are not missed.

Starting prices (18 December 2026) are estimates: the median of used Buy It Now asking prices on eBay UK for that
exact item, times 0.9, because things sell for less than they are listed at. Each one says so in `basis`.
Cards too scarce on eBay UK for that (fewer than 5 clean listings) are priced from 3 listings, or else from a
similar card's price (for example RX 7800 XT = RX 6800 XT x 1.05); their `basis` starts with "low confidence".
eBay's sold-price API needs separate approval from eBay, so asking prices are the best data available here.
Check sold listings for anything you plan to buy, and edit the price on the dashboard.

### r/HardwareSwapUK

Read through Reddit's official API only. The scan reads the 100 newest posts, keeps sales (`[W]` wants money),
skips sold and closed posts, and turns each GPU or RAM kit with a clear price into a listing. Items it can't tie
to one price are skipped rather than guessed. To switch it on:

1. Sign in to Reddit and create an app at https://www.reddit.com/prefs/apps (type "script"). Reddit now approves
   new apps by hand, so this can take a while.
2. Add `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` to the cloud environment's variables.

### Telegram alerts

1. In Telegram, message @BotFather, send `/newbot` and follow the steps. It gives you a bot token.
2. Add `TELEGRAM_BOT_TOKEN` to the cloud environment's variables.
3. Open your new bot in Telegram and send it `/start`. The next scan links to that chat and saves it.

Each new deal is sent once, best profit first, at most 10 a run (the rest are counted in one message).
An auction is sent once it ends within 6 hours, with the most to bid. Settings are in `config/alerts.json`.

## How a listing is scored

1. **Match** the title to one benchmark item. Model, Ti/Super/XT and VRAM must all match, so an RTX 3080 Ti 12GB is
   never an RTX 3080 10GB and an RX 7900 XT is never an XTX. Laptop GPUs, faulty, spares, untested, box only,
   coolers, backplates, water blocks, boards with the chips removed and full PCs are excluded. So is anything whose eBay condition is "For parts or not working", whatever the title says. For RAM, DDR4 and DDR5 are kept apart, and so are single sticks, kits and SO-DIMMs.
   Anything ambiguous goes to **check manually** instead of being guessed.
2. **Total buy cost** = price (or current bid) + postage to you + the buyer fee for that platform
   (eBay Buyer Protection on private sellers, Vinted's buyer fee, nothing for Facebook or Gumtree collections).
3. **Fees** on resale = (sale x 9.9% + sale x 0.35% + £0.40) x 1.20 VAT.
4. **eBay profit** = sale - fees - outbound postage (£10) - total buy cost. **Local profit** = sale - total buy cost.
5. **Deal** if total buy cost is at least 25% below benchmark and eBay profit is at least £30.
   More than 50% below is **possible scam**. A blank benchmark is **needs benchmark** and never scored.
6. **Max to pay** is the lower of 75% of benchmark and the cost that leaves £30 profit, and then the item price
   or bid that fits under it once this listing's postage and buyer fee are added.

The sale price is the benchmark: the typical used sold price.

## Files you edit

- `config/config.json`: every fee rate, deal rule, outbound postage, seller type, and the trading allowance limit.
- `config/benchmarks.json`: typical used prices with a `lastUpdated` date. Over 7 days old shows a warning.
  Set `price` to `null` for "needs benchmark". Prices saved on the dashboard win over this file; items added
  here later are picked up even if the dashboard saved an older list.
- `config/searches.json`: results per search, the auction pass, and any extra searches.
- `config/alerts.json`: Telegram alert limits.
- `.env`: API keys (copy `.env.example`). It is in `.gitignore`.

## Fee sources (checked 16 December 2026)

- eBay UK business selling fees: graphics cards and memory are in Computers, Tablets & Networking at 9.9%,
  not one of the 6.9% exceptions. Regulatory operating fee 0.35%, per-order fee £0.40 over £10, all plus VAT.
  eBay charges these on item price plus postage charged, so `postageChargedToBuyer` is added to the fee base.
- eBay Buyer Protection fee (paid by buyers on UK private-seller items): £0.10 + 7% up to £20 + 4% from £20 to
  £300 + 2% from £300 to £4,000.
- Vinted buyer fee: Vinted says "usually 3% to 8% + £0.30 to £0.80". The config uses the top of that range.
