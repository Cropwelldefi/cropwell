# Liquidity

The `#pool` page puts ETH and a second token into a Uniswap v3 pool. The user's wallet calls Uniswap's own position manager, and the position belongs to the user.

| Network | Pools |
|---|---|
| Robinhood Chain | ETH/USDG 0.05% and 0.3%; CASHCAT, cbBTC, HMM, PONS, TENDIES and VIRTUAL against ETH |
| Base | ETH/USDC 0.3% and 0.05%, ETH/cbBTC 0.05%; AAVE, BNKR, BRETT, CLANKER, DEGEN, doginme, DRB, MORPHO, TOSHI, UNI and VVV against ETH |

- **Fees:** the project owner receives 1% of the trading fees a user collects through this page, and nothing from the deposit. The position manager sends that share in the same transaction. Uniswap keeps part of each pool's fee, which the page reads from the pool. A user can collect through Uniswap's own site without the Cropwell share.
- **Checks before signing:** the pool must come from Uniswap's factory, and its price must be within about 2% of the ten-minute average. A price move of more than 1% cancels the transaction. For meme and other tokens the limits are 5% for a deposit, 10% for a withdrawal, and a 3% move, approvals are for the exact amount, and payouts go to the connected account.
- **Impermanent loss:** the review shows how much less the position would be worth than simply holding when ETH falls or rises, before fees. No return is promised or estimated.
- **Meme and other tokens:** `lp.tokens` in `mainnet-config.js`, with one rule for all, written there. Being listed is not a recommendation. The page shows each token's address and GoPlus' scan, and the user must confirm that they compared the address and can lose the money.
- **Any other token:** visitors can paste a contract address. The page looks for Uniswap v3 pools with ETH that hold at least 1 ETH and keeps the token in that browser only. Uniswap v2 and v4 pools do not work here.
- **Deposits are refused** when the scan says the token cannot be sold, taxes transfers or (for pasted tokens) lets its owner change balances, or when the pool keeps too little price history. Withdrawals are never blocked by the scan.
- **Past fees:** the table shows each listed pool's fees over the past 24 hours as a yearly rate (APR), from DEX Screener through `netlify/functions/pools.mjs`. It is a pool average after Uniswap's part and Cropwell's 1%, leaves out price losses and is not a forecast.
- **CWELL:** a pool launched on Pons accepts outside liquidity but pays it no fees, because Pons' hook takes the whole trading fee and the pool's own fee is 0. It is therefore not offered here.
- **Tests:** `test/pool.test.js` needs no network. `scripts/check-pools.js` reads the pools on mainnet. `scripts/try-pool.js` uses the real page on a local copy of each network.

[Back to the overview](../README.md)
