# Cropwell contracts

Unaudited. For local networks (31337), Robinhood Chain Testnet (46630) and Base Sepolia (84532) only. See [docs/contracts.md](../docs/contracts.md) for fees and the team share.

```sh
npm ci
npm test
npm run build    # compile, and copy the ethers library for the site build
```

Name and ticker are set in `brand.js`. `contracts/test/` holds test helpers that must never be deployed.

## Known limits

- Large swaps produce a protocol fee slightly below 0.05%, because of how Uniswap V2 calculates it.
- `Autopilot.run()` skips a failing step without giving the reason. Call that contract directly to see it.
- The team sale threshold is stored in WETH, so its dollar value moves with the ETH price.
- Team sales are visible in the mempool. The 3% limit against the average price reduces sandwich losses but does not remove them.
- The farms' part of a trading fee is swapped to WETH without a price limit, so that small amount can lose value to price manipulation.
- Trading fees that reach the token farms during a running 7-day period may wait for the next one.
