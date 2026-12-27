# Bridge

The `#bridge` page moves the main coin and dollar coins between Base, Robinhood Chain, Ethereum, BNB Chain, Arbitrum One, OP Mainnet, Polygon, Avalanche, Linea, Unichain, Ink and World Chain, and from any of them to Solana. Any listed asset can arrive as any other. Networks and tokens are in `bridge.nets` in `site/js/mainnet-config.js`. It uses 0x's cross-chain service, limited to Relay.

- **Fees:** 0.5% (`bridge.fee`), to the project owner, taken on the network the user sends from. 0x adds 0.15%. Relay's own cost is part of the quoted price. The page shows the total, and refuses a transfer that would cost more than 5%. When the two assets are of different kinds, the server works the cost out with Chainlink's prices on Ethereum. Without a price newer than 26 hours there is no quote.
- **Solana:** it can only receive. The user enters the address or takes it from a Solana wallet, which signs nothing. The page checks its form, the server looks the account up and refuses tokens and programs, and the user must tick that the address was compared. Sending from Solana needs a Solana address for the fee and is not built.
- **Checks before signing:** `site/js/mainnet-route.js` takes the transaction apart and refuses it unless it does only this: pay the stated fee once, pay at most one small fee for 0x, and put everything else into Relay's deposit contract in the user's name. Between assets of different kinds, 0x often swaps the money into a dollar coin first. That one swap must take all of the rest, pay the bridge contract, guarantee a minimum within the 5% limit, and run through a contract in 0x's registry. The 0x contract must be in 0x's on-chain registry. Approvals are for the exact amount.
- **What cannot be checked:** the receiving address and amount on the other network are held by Relay, not written in the transaction. The server sends a receiving address only for Solana. Everywhere else 0x uses the sender's own.
- **Contract wallets are refused**, because the same address may not exist or may belong to someone else on the other network.
- **Failed transfers:** Relay refunds what it received, minus network costs. The project fee and 0x's fee are not returned. The page says so before signing.
- **Why Relay and not Across:** both cover these networks through 0x. Across' current contract takes only a code for the order, so the page could not see whose deposit it is.
- **Rate limit:** `netlify/bridge.mjs` is called by `swap.mjs`, so both share one rule.
- **Tests:** `test/bridge.test.js` needs no network. `scripts/check-bridge.js` checks real quotes. `scripts/try-bridge.js` sends real quotes on a local copy of four networks.

[Back to the overview](../README.md)
