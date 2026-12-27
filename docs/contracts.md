# Cropwell's own contracts

> **For test networks only. Unaudited.** No independent party has reviewed these contracts. Do not deploy them to a mainnet or use them with real money. The site does not use them. It had a practice app that ran them with test tokens, which was removed on 26 December 2026.

## Fees

| Action | Fee | Who receives it |
|---|---|---|
| Swap in the CWELL pool | 0.30% | 0.25% to liquidity providers, 0.05% to the protocol |
| Trade through the trading desk | 0.15%, on top of each pool's 0.30% | 60% to the project owner, 40% to the token farms' rewards |
| Vault | None | |

The protocol's 0.05% is split 40% to the liquidity farm, 30% to CWELL staking and 30% to the project owner. The split is fixed in the contract. The recipient can move their own share to another address.

The CWELL/ETH liquidity farm pays from that fee share. The other 15 farms share a WETH budget. It is filled once at deployment, and their part of every trading fee is added to it. Rewards run in 7-day periods and stop when the budget is empty.

The farms' part is turned into WETH and collected in `FarmFunder.sol`. The first trade of each day pays it into the farms, and anyone can do it sooner. It can go nowhere else.

In total, a trade with ETH on one side costs about 0.45%. A trade between two tokens other than ETH passes through two pools and costs about 0.75%.

The trading fee and its split are set in one place, `FEES` in `protocol/scripts/lib-markets.js`, and are fixed once deployed. The contract refuses a trading fee above 0.30%.

## Team share of the test CWELL

These rules belong to the test contracts only:

- Total supply is 1,000,000,000 CWELL, minted once.
- 95% goes into the trading pool, and the starting liquidity is burned. 5% goes to the team through a lock contract.
- The team share is fully locked for 180 days, then released evenly over 540 days.
- The contract sells only when the market cap is above a threshold set at deployment, at most once every 24 hours, and at most 0.5% of the pool's token reserve each time. Proceeds go to the project owner.
- After 1,095 days the project owner can withdraw whatever was not sold.

The real CWELL token has no team allocation. The project receives 0.70% of every trade on Pons, out of a 1% fee.

## Deploy to a testnet

The public site has no deployment page. It had one that created a temporary key in the browser and asked for testnet ETH. That page was removed on 26 December 2026, because visitors never need it and the pattern resembles a scam. The steps are kept in `protocol/scripts/deployer.js` and are still tested. A temporary key signs all 28 transactions, and only the project owner runs them. An interrupted run continues where it stopped, and leftover testnet ETH goes back to the owner. The temporary key is refused on any network other than the two testnets. Never send real funds to it. The ETH is divided into 50% for the main pool, 25% for the test token pools, 15% for the practice asset pools and 10% for farm rewards. The deployment has been tested on local networks using both testnet chain ids, not on the public testnets.

[Back to the overview](../README.md)
