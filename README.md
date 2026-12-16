# UK deal finder for used GPUs and RAM

Flags used graphics cards and RAM in the UK that you can buy and resell at a profit after eBay fees.
It never buys, bids or messages sellers. Every purchase is yours to make.

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 | Profit calculator, title matching, tests | Done |
| 2 | Private dashboard website with mock data, manual checker, bought/sold log, trading allowance | Done |
| 3 | Live eBay Browse API (EBAY_GB) | |
| 4 | Telegram alerts for new deals, no repeats | |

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

Check a listing from the command line:

```sh
npm run check -- "RTX 3080 10GB Founders Edition" 285 9.99
npm run check -- "RTX 3070 8GB" 150 0 facebook
npm run check -- "RTX 3090 24GB" 600 12 ebay auction
```

## How a listing is scored

1. **Match** the title to one benchmark item. Model, Ti/Super and VRAM must all match, so an RTX 3080 Ti 12GB is
   never an RTX 3080 10GB. Laptop GPUs, faulty, spares, untested, box only, coolers, backplates, water blocks
   and full PCs are excluded. For RAM, DDR4 and DDR5 are kept apart, and so are single sticks, kits and SO-DIMMs.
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
  Set `price` to `null` for "needs benchmark".
- `.env`: API keys (copy `.env.example`). It is in `.gitignore`.

## Fee sources (checked 16 December 2026)

- eBay UK business selling fees: graphics cards and memory are in Computers, Tablets & Networking at 9.9%,
  not one of the 6.9% exceptions. Regulatory operating fee 0.35%, per-order fee £0.40 over £10, all plus VAT.
  eBay charges these on item price plus postage charged, so `postageChargedToBuyer` is added to the fee base.
- eBay Buyer Protection fee (paid by buyers on UK private-seller items): £0.10 + 7% up to £20 + 4% from £20 to
  £300 + 2% from £300 to £4,000.
- Vinted buyer fee: Vinted says "usually 3% to 8% + £0.30 to £0.80". The config uses the top of that range.
