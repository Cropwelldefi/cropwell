# AI assistant (MCP)

People can connect their own AI app to `https://cropwell-defi.netlify.app/mcp`, with no sign-in. The `#agent` page explains how. The AI runs on the user's own account, so Cropwell pays no AI costs.

| Tool | What it does |
|---|---|
| `list_tokens` | Networks, tokens, addresses and fees |
| `get_swap_quote` | A current 0x price, and a link that opens the swap page with the trade filled in |
| `get_earn_info` | The Morpho vaults' past rates, size, free money and what backs them |

- **No trading by the AI:** no tool signs, sends or holds anything, and none asks for a wallet address. The user reviews the trade and signs in their own wallet, after the same checks as any other swap.
- **Links:** `/swap/<chain id>/<pay>/<receive>/<amount>` fills in the form. `site/js/mainnet-link.js` accepts only listed networks and tokens and a plain amount. A link cannot set an address, a fee or a slippage limit.
- **Limits:** 60 requests a minute per address, and 90 0x quotes a minute per running server instance. Quotes are reused for 10 seconds. Netlify's free plan allows two rate limit rules per project, and `swap.mjs` and `mcp.mjs` use both.

[Back to the overview](../README.md)
