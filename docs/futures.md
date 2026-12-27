# Futures

The `#futures` page trades perpetual futures on Hyperliquid. Hyperliquid's exchange is not open source, so nothing is forked: the page is Cropwell's own and sends orders to Hyperliquid's public API. Deposits stay in the user's own Hyperliquid account. There is no Cropwell contract.

**Trading is not open yet.** The page shows live prices, charts and order books. While `perps.open` in `site/js/mainnet-config.js` is `false`, the page makes no key, asks the wallet for no signature and sends nothing but questions about prices and balances. The check sits right before each signature and each request, not only on the buttons. It opens after a test with real funds and the owner's yes. The points below describe the page once it is open.

- **Trading key:** wallets do not sign Hyperliquid's orders directly. The page makes a key in the visitor's browser, and the visitor's wallet approves it for 7 days. It can trade and cannot withdraw. It stays in that browser's storage and is never sent anywhere.
- **Fees:** 0.05% of the position's value to the project owner on each order (`perps.feeTenthBps`), through Hyperliquid's builder codes. Hyperliquid requires the fee address to hold 100 USDC in its futures account. Until it does, the page charges no Cropwell fee and says so. Each user approves the fee once in their wallet.
- **Before an order is sent:** the page shows size, expected and worst price, margin, estimated liquidation price and fees. It refuses a stop loss that lies beyond liquidation, a size the book cannot fill within 1%, and leverage above the market's limit. New positions use isolated margin.
- **Withdrawals:** the user's wallet signs each one. The page only sends USDC to the connected address on Arbitrum One. Hyperliquid keeps $1.
- **Places:** new positions are closed where `perps.blocked` says so, and where the place is unknown. Closing, cancelling and withdrawing always work.
- **Checks:** `test/futures.test.js` compares signatures with Hyperliquid's own SDK. `scripts/try-futures.js` uses the page against an imitation of the exchange. `scripts/check-futures.js` compares it with the real one, without trading.

[Back to the overview](../README.md)
