# Security

## Report a problem

Please report security problems privately, not in a public issue. On this repository's **Security** tab, choose **Report a vulnerability**. Only the maintainers can read the report.

Please include:

- the page or file, and the network and token involved
- the steps that show the problem
- what an attacker could gain

Never send a private key or seed phrase. We never ask for one.

There is no paid bug bounty and no promised response time.

## What to report here

- The live site at https://cropwell-defi.netlify.app and the server functions in `netlify/`
- The checks that run before a user signs, in `site/js/mainnet*.js`
- A copy of the site, or a fake CWELL token, that uses Cropwell's name

Problems in 0x, Relay, Morpho, Uniswap or a wallet should go to that project. If Cropwell makes such a problem worse, please report it here too.

## Current state

No independent audit has been done. Only the current version of `main` is supported. The contracts in `protocol/` are for test networks only and are not used by the site.
