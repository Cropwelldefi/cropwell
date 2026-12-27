# Launching tokens

The `#launch` page lets a user fill in and check a token made through Clanker v5's contracts. **Launches are not open yet**: the page is shown, but it sends nothing. No Cropwell contract is involved.

- **The switch:** `launch.send` in `site/js/mainnet-config.js`. Unless it is true, no wallet is asked to sign or send, and this is checked right before each transaction. Turning it on needs the owner's yes and an email address for reports in `launch.report`. `launch.open` lists the networks where the form is shown; empty hides it. Both take effect with a release.
- **Texts on the site:** in `src/index.html`, blocks marked `<!--launch … launch-->` appear when the form is shown, and those marked `launch-on` or `launch-off` follow the switch.
- **Netlify's preview of a pull request** turns the switch on for the owner's fee wallet only (`launch.preview`, set by `scripts/build.js`), for a test with real funds.
- **Fees:** the creator picks their own part, 0.5% to 3.5% of each trade. The project owner gets 1% and Clanker 0.5%, so traders pay 2% to 5%. It is fixed at launch. The page stops if Clanker's own figures differ.
- **Limits:** copies of known names are refused, the name can never be changed, the creator gets no tokens at launch, and there are no holder dividends. `netlify/functions/launch.mjs` closes the form in the countries in `launch.blockedCountries`, or when the country is unknown.
- **Locked liquidity:** Clanker's hook holds the starting liquidity and has no way to take it out. The creator gets no tokens, so there is nothing else to lock.
- **Description, X account and picture:** stored in the token itself and checked again when read. Text with links is refused. Pictures are redrawn small in the browser, and nothing is uploaded to Cropwell.
- **Token pages:** each token has one page with a warning and a report link, and a button that opens it on the swap page as a pasted, unchecked token. Add `"<network>:<address>"` to `launch.hidden` to hide one. It stays on the network.
- **These limits only cover this site.** Anyone can still use Clanker directly.
- **Known risks:** Clanker's auditors left findings open. One Clanker key sets the opening price and the settings for new launches.
- **Collecting the project's share:** anyone can call `claimFor(fee recipient, zero address)` on Clanker's escrow contract. The money always goes to the recipient.
- **Tests:** `test/launch.test.js` needs no network. `scripts/try-launch.js` launches, buys, sells and collects fees on a local copy of each network. It first goes through the page as it is released, with a wallet connected, and fails if that wallet gets any signing or sending request while the switch is off.

[Back to the overview](../README.md)
