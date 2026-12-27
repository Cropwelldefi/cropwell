# Cropwell

Swap, bridge, lend and add liquidity from your own wallet, on Robinhood Chain, Base and other networks.

**[Open the site](https://cropwell-defi.netlify.app)** · [Status](#status) · [Fees](#fees) · [How it protects users](#how-it-protects-users) · [Risks](#risks) · [Report a security problem](SECURITY.md)

![The Cropwell home page](docs/images/home.png)

Cropwell is a website in English and Chinese that leads to established DeFi protocols. It never holds users' funds: every trade is signed in the user's own wallet and carried out by contracts from 0x, Relay, Morpho or Uniswap.

> **No independent audit has been done.** The site uses real money, and it can be lost. Please read the [risks](#risks) first.

## What it does

| Feature | Runs on | Networks | Details |
|---|---|---|---|
| Swap | 0x | Robinhood Chain, Base | [docs/swap.md](docs/swap.md) |
| Bridge | 0x and Relay | 12 networks, and to Solana | [docs/bridge.md](docs/bridge.md) |
| Earn | Morpho vaults, and staked ETH through 0x | Robinhood Chain, Base | [docs/earn.md](docs/earn.md) |
| Liquidity | Uniswap v3 | Robinhood Chain, Base | [docs/liquidity.md](docs/liquidity.md) |
| Launch a token (not open yet) | Clanker v5 | Robinhood Chain, Base | [docs/launchpad.md](docs/launchpad.md) |
| Futures (view only for now) | Hyperliquid | Hyperliquid | [docs/futures.md](docs/futures.md) |
| AI assistant (MCP) | Quotes and links only, it cannot trade | Robinhood Chain, Base | [docs/ai-assistant.md](docs/ai-assistant.md) |
| Token list and live data | Public market and blockchain data | Robinhood Chain, Base | [docs/data.md](docs/data.md) |

## Status

| | |
|---|---|
| Swaps | Open. Real 0x quotes are checked every six hours |
| Earn | Open. Deposits and withdrawals tested on local copies of both networks, not with real funds |
| Bridge | Open. Real quotes checked for every network. Sending tested on local copies of Base, Robinhood Chain, Ethereum and BNB Chain. Arrival not tested with real funds |
| Liquidity | Open. Adding, collecting and withdrawing tested on local copies of both networks, not with real funds |
| Launching tokens | Not open yet. The form can be viewed and sends nothing. Tested on local copies of both networks, not with real funds |
| Futures | Live prices and charts only. Trading is not open, and no order has been placed with real funds |
| Independent audit | Not done |
| CWELL token | Not launched. Planned on Pons (Robinhood Chain). The official address will appear on the site and in [`src/token.json`](src/token.json). Until then, any token called CWELL is not ours |
| Cropwell's own contracts | For test networks only. Unaudited, not used by the site and never deployed to a mainnet. See [docs/contracts.md](docs/contracts.md) |

## Fees

The project owner receives these fees. The site shows them before the user signs.

| Action | Cropwell fee | Other costs |
|---|---|---|
| Swap | 0.25% | 0x's 0.15% on some pairs, pool fees, network cost |
| Bridge | 0.5% | 0x's 0.15%, Relay's cost, network cost |
| Earn | None on vaults; staking ETH is a swap, 0.25% | The vault's own fees |
| Liquidity | 1% of the trading fees collected through the site, nothing from the deposit | Uniswap's part of the pool fee, network cost |
| CWELL trades on Pons, after launch | 0.70% | 0.30% to Pons |

The swap, bridge and liquidity fees and the address that receives them are in [`site/js/mainnet-config.js`](site/js/mainnet-config.js), which the site and its server functions share. The planned CWELL token has a fixed supply of 1 billion and no team allocation.

## How it protects users

- **Transactions are checked before signing.** The site decodes each swap and bridge transaction and refuses it if the fee is higher than stated, the payout goes elsewhere, or the contract is not in 0x's registry.
- **Approvals are for the exact amount**, never unlimited.
- **Bad trades are stopped.** A price impact above 15% and a bridge transfer that costs more than 5% are blocked.
- **Keys stay with the user.** The site never asks for a private key or seed phrase.
- **Every change is tested.** Tests must pass before a release, and the live site is checked every six hours.

Each page in `docs/` also says what the site cannot check.

## Risks

- The code can have bugs. Most of it was written by an AI assistant (Claude) for the project owner, and no independent expert has reviewed it. Passing tests does not make it safe.
- Swaps are final, a bridge transfer can fail or arrive late, and lending can lose money.
- The site depends on 0x, Relay, Morpho, Uniswap and the networks it runs on. Any of them can fail.
- Crypto tokens can lose all their value. Nothing here promises a return.

This repository describes software. It is not an offer or investment advice, and it is not directed at residents of mainland China. Some places restrict crypto services, so check your local rules.

## Run it yourself

You need Node.js 22.

```sh
npm run setup    # install dependencies
npm run build    # build the site
npm run serve    # open http://127.0.0.1:4173
npm test         # run every test
```

[docs/development.md](docs/development.md) explains the layout, the tests and how changes are released.

## License

[MIT](LICENSE)
