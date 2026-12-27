# Token list and live data

## Token list

The `#tokens` page lists up to 40 actively traded tokens per network, each with a status: strong buying, strong selling, high rug risk, no clear pressure or not enough data. `#tokens/<chain id>/<address>` opens any one token. A status describes data and is not advice.

- **Rules:** `site/js/token-rules.js`, the same for every token, CWELL included. The page prints the limits from that file.
- **Data:** `netlify/token-data.mjs`. Prices, trade counts and pools come from DEX Screener, whose terms allow commercial use but not a competing product. Its paid boosts and ads are not used. Honeypot.is scans contracts on Base only. When a scan and real trades contradict each other, the page says so and gives no status.
- **GoPlus is off here:** its terms ask for written permission before commercial use of its data. Turn on `goplus` in `token-rules.js` only once GoPlus has given it, and show its logo and "Powered by GoPlus". It would add scans on Robinhood Chain.
- **Not used:** GeckoTerminal/CoinGecko and DexPaprika, because their free plans do not include commercial use.
- **Limits:** one answer per network is reused for five minutes. Looking up an address goes through `/api/swap?kind=check`, which has a rate limit.

## Live data

The `#stats` page shows CWELL burned, the money in Cropwell's own vaults (TVL) and the latest swaps. `netlify/functions/stats.mjs` collects the numbers, and one answer is reused for two minutes. A source that cannot be read shows as unavailable, never as a guess.

| Number | Source |
|---|---|
| Swaps and volume | 0x's Trade Analytics for this site's API key, only swaps that paid the project fee. New swaps appear after about 15 minutes. Each status comes from the network's receipt. Trades between two unlisted tokens do not count towards the volume |
| TVL | `totalAssets()` of each vault marked `own: true` in `site/js/mainnet-config.js`. There is none yet. Morpho vaults run by others are never counted |
| CWELL burned | Balance of `0x000000000000000000000000000000000000dEaD`, once `src/token.json` has the token's address |

`scripts/check-stats.js` reads them from the live site after each release and every six hours.

[Back to the overview](../README.md)
