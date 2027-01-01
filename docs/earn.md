# Earn

The `#earn` page compares every option side by side: the yearly rate as APY and APR, all deposits, and how much can be withdrawn now. Visitors filter by token, network and what backs the loans. Each vault has its own page, `#earn/<id>`, where the user's wallet calls the vault directly.

- **Vaults:** Morpho Vaults V2, listed in `site/js/mainnet-config.js` (`vault` and `more` of each network). To be listed, a vault must be in Morpho's own list, run by a named firm, open to everyone, give at least three days' notice before it can lend somewhere new, and pass a deposit and a full withdrawal on a local copy of the network.
- **Staking:** Lido's wstETH, Coinbase's cbETH and Rocket Pool's rETH on Base (`stake` in `mainnet-config.js`). Staking swaps ETH for the token and unstaking swaps back, with the same form logic, checks and fee as the swap page. The page shows what both swaps cost and how many months of rewards that takes. Restaked tokens are not listed.
- **RWA and stocks:** some vaults lend dollars against tokenized credit, funds or stocks. The stock tokens themselves are not offered: they pay no interest and their issuers bar several countries.
- **Fees:** Cropwell takes none and earns nothing on these vaults. Staking pays the usual swap fee. The vault's own fees are read from the contract and shown before confirming.
- **Order:** the list starts with loans against Bitcoin and ETH, never with the highest rate unless the visitor asks for that.
- **Checks before signing:** Morpho's factory must confirm the vault, it must hold the expected token, a deposit must be worth at least 99.9% of the money put in, and each call is tried on the network first. Approvals are for the exact amount, and the receiver is always the connected account. For WETH vaults, missing WETH is made from ETH at the network's own WETH contract.
- **Rates:** Morpho's average over the past seven and thirty days, after the vault's own fees, and for staking the recent rate each firm publishes (Lido's is a seven-day average). APR is worked out from APY, `ln(1 + APY)`. They are not a forecast.
- **What backs the loans** is read live from Morpho's public service, and the names of the tokens from the network.
- **Room for deposits:** a vault passes each deposit on to one market chosen by its manager, and refuses it when that market, its collateral or the adapter has reached its limit. The page reads those limits from the vault (`rooms()` in `mainnet-vault.js`). A full vault stays in the list, marked "No deposits right now", and its deposit button is off. Withdrawals stay open.
- **Tests:** `test/earn.test.js` needs no network. `scripts/check-earn.js` reads every vault on mainnet. `scripts/try-earn.js` uses the real page on a local copy of each network and goes through every vault. `scripts/try-stake.js` stakes and unstakes with real quotes on a local copy of Base.

[Back to the overview](../README.md)
