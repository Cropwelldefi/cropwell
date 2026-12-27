# Swaps

The `#mainnet` page swaps ETH and major tokens. 0x finds the route and its contracts carry out the trade. The user signs in their own wallet, and Cropwell never holds funds.

| Network | Tokens |
|---|---|
| Robinhood Chain | ETH, USDG, WETH |
| Base | ETH, USDC, USDT (bridged, not issued by Tether), cbBTC, EURC, wstETH, cbETH, rETH, WETH |

- **Any other token:** a visitor can paste a contract address. The rules are in `site/js/mainnet-token.js`. `netlify/token.mjs`, served by the price function, reads the name, symbol and decimals from the network and looks the token up in GoPlus' public risk scan. The page shows the full address, transfer taxes, warning signs and what selling straight back would return. A swap into such a token is blocked when 0x finds no way back. These tokens stay in the visitor's browser, never join the list above, and trade only against a listed token.
- **Fees:** 0.25% to the project owner, taken in the asset paid, or in the asset received when a pasted token is sold. Once CWELL exists, wallets holding it pay less: the tiers are `holderTiers` in `site/js/mainnet-config.js`, and `netlify/holder-fee.mjs` reads the balance. Until then nobody gets a lower rate. 0x adds its own 0.15% on some pairs and keeps any gain when a trade fills better than quoted. Pool fees are part of the price, and the network cost is extra.
- **Checks before signing:** the page decodes each quote and refuses it unless the payout goes to the user, in the right token, with at least the minimum shown, through a contract listed in 0x's on-chain registry. Approvals are for the exact amount. A price impact above 15% is blocked.
- **Settings:** networks, token addresses with their sources, the fee and its recipient are in `site/js/mainnet-config.js`. The page and the server function share that file.
- **API key:** `netlify/functions/swap.mjs` asks 0x for prices, so the key stays on the server. Set `ZEROX_API_KEY` as a secret environment variable for Functions on Netlify, never in this repository. Removing it and releasing again closes mainnet swaps.

[Back to the overview](../README.md)
