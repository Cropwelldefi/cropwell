# Development and releases

## Run it

You need Node.js 22.

```sh
npm run setup           # install dependencies for the site and the contracts
npm run build           # compile the contracts and build site/
npm run serve           # open http://127.0.0.1:4173
```

```sh
npm test                # contract tests, then the site tests (build first)
npm run build:checked   # build, and stop if any contract test fails
```

## Layout

| Path | What it holds |
|---|---|
| `src/` | Page source (`index.html`) and the real token's address (`token.json`) |
| `site/` | The folder to host. Built files in it are not committed |
| `site/js/mainnet*.js` | Mainnet swap, bridge, Earn and liquidity pages, their settings and their checks |
| `netlify/functions/` | Server functions: `swap.mjs` asks 0x for prices, `mcp.mjs` serves AI apps, `stats.mjs` collects the live data, `tokens.mjs` serves the token list, `launch.mjs` says where the launch form is shown |
| `protocol/contracts/` | Solidity contracts, not used by the site |
| `protocol/scripts/` | Deployment steps, used by the tests and the testnet deployer |
| `protocol/test/` | Contract tests |
| `scripts/` | Site build and repository checks |

Edit `src/index.html`, not `site/index.html`. The swap fee on the page is read from `site/js/mainnet-config.js` during the build.

## Changes and releases

Changes go through a pull request. Each one runs the tests, builds the site and checks for committed keys. The built site is attached to the run as `cropwell-site`.

Merging to `main` releases the site through Netlify, using the settings in `netlify.toml`. A release happens only if every test passes, and it is skipped when nothing that affects the site changed. The `Live site` check then waits for the new version to appear and tries it in a browser. The same check runs every six hours. To undo a release, open an earlier deploy in Netlify and publish it again.

Changes to contract addresses, fees, fee recipients, transaction building or the token list need the project owner's approval before release. The check marks pull requests that touch those files. The project owner starts every deployment. Mainnet transactions, if there ever are any, are signed only by the project owner in their own wallet.

Never commit a private key, a seed phrase or an `.env` file.

[Back to the overview](../README.md)
