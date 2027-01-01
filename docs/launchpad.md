# Launching tokens

The `#launch` page lets a user fill in and check a token made through Clanker v5's contracts. **Launches are not open yet**: the page is shown, but it sends nothing. No Cropwell contract is involved.

- **The switch:** `launch.send` in `site/js/mainnet-config.js`. Unless it is true, no wallet is asked to sign or send, and this is checked right before each transaction. Turning it on needs the owner's yes and an email address for reports in `launch.report`. `launch.open` lists the networks where the form is shown; empty hides it. `launch.sendOn` lists the networks where a launch can be sent once the switch is on; a network goes there after `scripts/try-launch.js` has passed on it. Both take effect with a release.
- **The form:** token details, network and pair, fees and protection, an optional first buy, and a review that tries the launch on the network first without sending it.
- **Networks:** Base, Robinhood Chain, BNB Chain, Ink, Monad, X Layer and Arc, each with Clanker v5's own contracts. Those outside `chains` are in `launch.nets`. Swap covers only the first two, so token pages on the others link to Clanker's site for trading. Clanker has closed new launches on Ethereum, Arbitrum and Unichain.
- **Pairs:** the network's own coin, a stablecoin, and cbBTC on Base (`launch.pairs`). Arc's own coin is USDC, so that is its one pair. Before each launch the page checks that Clanker accepts the asset with the expected decimals.
- **First buy:** the creator can buy in the launch transaction itself, only with the network's own coin. The launch fails if it would give 5% less than the dry run showed. The token's page shows how much of the supply the creator's wallet holds.
- **Sharing the creator's part:** with up to three more wallets, in whole percent, fixed at launch. Each wallet controls only its own part and collects it itself.
- **Protection against bots:** on by default. The tax then starts at 99% and falls to the normal rate in 20 seconds; the extra part goes to Clanker.
- **Texts on the site:** in `src/index.html`, blocks marked `<!--launch … launch-->` appear when the form is shown, and those marked `launch-on` or `launch-off` follow the switch.
- **Netlify's preview of a pull request** turns the switch on for the owner's fee wallet only (`launch.preview`, set by `scripts/build.js`), for a test with real funds.
- **Fees:** the creator picks their own part, 0.5% to 3.5% of each trade. The project owner gets 1% and Clanker 0.5%, so traders pay 2% to 5%. It is fixed at launch. The page stops if Clanker's own figures differ.
- **Automatic burn, optional:** `launch.burnRates`, 0.5%, 1% or 2% of each trade through Clanker's own burn setting, on top of the other parts and within the 5% total. Clanker takes it in the launched token and credits it to `0x…dEaD` in its escrow, from where it can go nowhere else. The supply figure of the token does not fall.
- **Limits:** copies of known names are refused, the name can never be changed, the creator gets no tokens except through a first buy, and there are no holder dividends. `netlify/functions/launch.mjs` closes the form in the countries in `launch.blockedCountries`, or when the country is unknown.
- **Locked liquidity:** Clanker's hook holds the starting liquidity and has no way to take it out. Tokens the creator buys are not locked.
- **Description, X account and picture:** stored in the token itself and checked again when read. Text with links is refused. Pictures are redrawn small in the browser, and nothing is uploaded to Cropwell.
- **Token pages:** each token has one page with a warning and a report link, and a button that opens it on the swap page as a pasted, unchecked token. Add `"<network>:<address>"` to `launch.hidden` to hide one. It stays on the network.
- **These limits only cover this site.** Anyone can still use Clanker directly.
- **Known risks:** Clanker's auditors left findings open. One Clanker key sets the opening price and the settings for new launches.
- **Collecting the project's share:** anyone can call `claimFor(fee recipient, asset)` on Clanker's escrow contract of each network, with the zero address for its own coin and the token address for any other pair. The money always goes to the recipient.
- **Tests:** `test/launch.test.js` needs no network. `scripts/try-launch.js` launches with a first buy and a shared fee, then buys, sells and collects fees on a local copy of each network (Arc needs the `anvil` of Arc Foundry, set in `ANVIL`). It first goes through the page as it is released, with a wallet connected, and fails if that wallet gets any signing or sending request while the switch is off.

[Back to the overview](../README.md)
