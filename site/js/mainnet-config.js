// Everything about the real-money pages that can affect user funds: networks, tokens, vaults, fee and recipient.
// The page and the server function both read this file. Changing it needs the project owner's yes.
(function (root) {
  const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
  const config = {
    // The project's fee on each swap, in hundredths of a percent, taken in the asset the user pays.
    // All of it goes to the recipient.
    fee: { bps: 25, recipient: "0x66AF252533137b17621153fAB4761d419019ABb2" },
    // What CWELL holders pay instead once CWELL exists: [whole CWELL held, fee], largest first.
    holderTiers: [[5_000_000, 12.5], [1_000_000, 15], [100_000, 20]],
    native: NATIVE,
    // 0x: the only contract that may be approved, and the registry that says which Settler contracts are genuine.
    // Source: github.com/0xProject/0x-settler (README).
    allowanceHolder: "0x0000000000001fF3684f28c67538d4D072C22734",
    settlerRegistry: "0x00000000000004533Fe15556B1E086BB1A72cEae",
    slippageBps: [10, 50, 100, 300],
    // Bridge: 0x's cross-chain service, limited to one provider, Relay. It has its own fee, in hundredths of a percent, paid to fee.recipient.
    // maxCostPct: a transfer that loses more than this is refused.
    // 0x's contract above, its registry and Relay's deposit contract have the same address on every network here, except the last one on Linea (api.relay.link/chains).
    // scripts/check-bridge.js reads them all. slippageBps counts for each swap on the way, of which there can be two.
    // kind: assets of one kind are worth the same. Between kinds, the cost is worked out with Chainlink's prices on Ethereum (docs.chain.link/data-feeds/price-feeds/addresses).
    // keep: how much of the network's coin the Max button leaves for the network cost.
    bridge: { fee: { bps: 50 }, provider: "relay", depository: "0x4cD00E387622C35bDDB9b4c962C136462338BC31", slippageBps: 50, maxCostPct: 5,
      feeds: { rpc: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"], ETH: "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419", BNB: "0x14e613AC84a31f709eadbdF89C6CC390fDc9540A", SOL: "0x4ffC43a60e009B551865A93d232E33Fce9f01507", AVAX: "0xFF3EEb22B5E3dE6e705b44749C2559d704923FD7", POL: "0x7bAC85A8a13A4BcD8abb3eB7d6b4d632c5a57676" },
      // reset: the token takes a new allowance only when the old one is zero.
      // USDC addresses: developers.circle.com/stablecoins/usdc-contract-addresses. BNB Chain's USDC and USDT are Binance's bridged versions.
      nets: {
        8453: { name: "Base", keep: "0.0005", rpc: "https://mainnet.base.org", scan: "https://basescan.org", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDC: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
        4663: { name: "Robinhood Chain", keep: "0.0005", rpc: "https://rpc.mainnet.chain.robinhood.com", scan: "https://robinhoodchain.blockscout.com", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDG: { address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", dec: 6, kind: "USD", name: "Global Dollar, issued by Paxos" } } },
        1: { name: "Ethereum", keep: "0.002", rpc: "https://ethereum-rpc.publicnode.com", scan: "https://etherscan.io", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDC: { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" }, USDT: { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", dec: 6, kind: "USD", name: "Tether USD, issued by Tether", reset: true } } },
        56: { name: "BNB Chain", keep: "0.001", rpc: "https://bsc-rpc.publicnode.com", scan: "https://bscscan.com", tokens: {
          BNB: { address: NATIVE, dec: 18, kind: "BNB", name: "BNB" }, USDC: { address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", dec: 18, kind: "USD", name: "Binance-Peg USD Coin, not issued by Circle" }, USDT: { address: "0x55d398326f99059fF775485246999027B3197955", dec: 18, kind: "USD", name: "Binance-Peg USDT, not issued by Tether" } } },
        // Solana can only receive for now. The user enters the address. SOL is 0x's sign for the coin itself, not for its wrapped token (docs.0x.org, Native Tokens Handling).
        999999999991: { name: "Solana", solana: true, scan: "https://solscan.io", tokens: {
          SOL: { address: "So11111111111111111111111111111111111111111", dec: 9, kind: "SOL", name: "Solana" }, USDC: { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
        42161: { name: "Arbitrum One", keep: "0.0005", rpc: "https://arb1.arbitrum.io/rpc", scan: "https://arbiscan.io", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDC: { address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
        10: { name: "OP Mainnet", keep: "0.0005", rpc: "https://mainnet.optimism.io", scan: "https://optimistic.etherscan.io", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDC: { address: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
        137: { name: "Polygon", keep: "0.5", rpc: "https://polygon-bor-rpc.publicnode.com", scan: "https://polygonscan.com", tokens: {
          POL: { address: NATIVE, dec: 18, kind: "POL", name: "POL" }, USDC: { address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" }, USDT: { address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", dec: 6, kind: "USD", name: "USDT0, the cross-network version of Tether USD" } } },
        43114: { name: "Avalanche", keep: "0.02", rpc: "https://api.avax.network/ext/bc/C/rpc", scan: "https://snowtrace.io", tokens: {
          AVAX: { address: NATIVE, dec: 18, kind: "AVAX", name: "Avalanche" }, USDC: { address: "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
        59144: { name: "Linea", depository: "0x59916DA825D2D2eC1BF878D71c88826F6633ecca", keep: "0.0005", rpc: "https://rpc.linea.build", scan: "https://lineascan.build", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDC: { address: "0x176211869cA2b568f2A7D4EE941E073a821EE1ff", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
        130: { name: "Unichain", keep: "0.0005", rpc: "https://mainnet.unichain.org", scan: "https://uniscan.xyz", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDC: { address: "0x078D782b760474a361dDA0AF3839290b0EF57AD6", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
        57073: { name: "Ink", keep: "0.0005", rpc: "https://rpc-gel.inkonchain.com", scan: "https://explorer.inkonchain.com", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDC: { address: "0x2D270e6886d130D724215A266106e6832161EAEd", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
        480: { name: "World Chain", keep: "0.0005", rpc: "https://worldchain-mainnet.g.alchemy.com/public", scan: "https://worldscan.org", tokens: {
          ETH: { address: NATIVE, dec: 18, kind: "ETH", name: "Ether" }, USDC: { address: "0x79A02482A880bCE3F13e09Da970dC34db4CD24d1", dec: 6, kind: "USD", name: "USD Coin, issued by Circle" } } },
      } },
    // Liquidity page: the project's share of the trading fees a user collects, in hundredths of a percent.
    // It goes to fee.recipient above and is never taken from the deposit.
    lpFeeBps: 100,
    // Futures page: orders go straight from the user's wallet to Hyperliquid's exchange. Cropwell has no contract there and holds nothing.
    perps: {
      // The one switch for futures. While it is false the page shows prices only: it makes no key, asks for no signature and sends no action.
      // Set it to true only after the owner's test with real funds and their yes.
      open: false,
      // Source: hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api
      http: "https://api.hyperliquid.xyz", ws: "wss://api.hyperliquid.xyz/ws", app: "https://app.hyperliquid.xyz",
      // Wallets refuse to sign Hyperliquid's orders directly, so the page makes a key that can only trade, kept in the visitor's own browser.
      // The visitor's wallet must approve it. Allowed by the owner on 27 December 2026 with this limit on its life.
      keyDays: 7, keyName: "cropwell",
      // The project's fee on each order, in tenths of a basis point (50 = 0.05%, Hyperliquid's limit is 100). Chosen by the owner on 27 December 2026.
      // It goes to fee.recipient. Hyperliquid refuses such orders unless that address holds minBuilderUsd in its futures account, so the page
      // checks this first and charges no Cropwell fee while it does not.
      feeTenthBps: 50, minBuilderUsd: 100,
      // Hyperliquid pays withdrawals out on Arbitrum One, to the address that signs, and keeps this many dollars (exchange endpoint, "withdraw3").
      withdrawFee: 1, withdrawMin: 2,
      // A market order may fill at most this far from the middle price.
      slippagePct: 1,
      // No new positions from here. Hyperliquid's terms exclude the US, Ontario and sanctioned places; the UK bans crypto derivatives for
      // retail clients (FCA, COBS 22.6); this site is not directed at mainland China. A dash names a part of a country (ISO 3166-2).
      blocked: ["US", "PR", "GU", "VI", "AS", "MP", "UM", "CA-ON", "CU", "IR", "KP", "SY", "UA-43", "UA-40", "UA-14", "UA-09", "GB", "CN"],
    },
    // Uniswap v3's own contracts and pools, one side always ETH. "lp" addresses: developers.uniswap.org/docs/protocols/v3/deployments.
    // Pool addresses come from that factory's getPool. scripts/check-pools.js reads all of them on-chain.
    // Launch page: other people's tokens, made by Clanker v5's contracts. "open" lists the networks where the form is shown. Empty hides it.
    // "send" is the one switch for real launches: unless it is true, the page sends nothing, whichever wallet is connected.
    // Turning it on needs the owner's yes and "report", an address people can write to.
    launch: {
      send: false, open: ["8453", "4663", "56", "57073", "143", "196", "5042"], report: "", blockedCountries: ["GB", "CN", "CU", "IR", "KP"],
      // Parts of each trade in Clanker's units, where 100% is 100000000. fee.recipient above gets 1%. The creator picks their own part, 0.5% to 3.5%.
      // Clanker adds 0.5%, so traders pay 2% to 5% on each buy and sell.
      projectRate: 1000000, creatorRate: { min: 500000, max: 3500000, step: 500000 },
      // Parts of each trade the creator can have taken out of circulation for good, through Clanker's own burn setting. The whole tax stays at 5% or less.
      burnRates: [0, 500000, 1000000, 2000000],
      // Reported tokens whose page is hidden here, as "8453:0x...". They stay on the network.
      hidden: [],
      // Networks where a launch can be sent once "send" is on. The others in "open" show the form only, until their test on a copy of the network has passed.
      sendOn: ["8453", "4663", "56", "57073", "143", "196", "5042"],
      // Solana, through Raydium LaunchLab. Not offered on the page yet. Rates in millionths of each trade: 1% to the project, 1% to the creator, and Raydium's own part.
      // Amounts in the token's 6 decimals and in SOL's 9: Raydium's usual curve, which sells 79.31% of the supply until 85 SOL is raised and then moves to a normal pool. That pool ("pool") takes 1% of each trade, of which Raydium keeps 16% and the project gets the rest.
      sol: { supply: 1000000000000000n, forSale: 793100000000000n, goal: 85000000000n, projectRate: 10000n, creatorRate: 10000n, protocolRate: 2500n, platform: { name: "Cropwell", web: "https://cropwell-defi.netlify.app", pool: "G95xxie3XbkCqtE39GgQ9Ggc7xBC8Uceve7HFDEFApkc" } },
      // What a token can be traded against. Clanker must have registered the asset, and the page checks that and its decimals each time.
      // The addresses are the same ones used on the swap and bridge pages. "native" is the network's own coin.
      pairs: { 8453: ["native", "USDC", "cbBTC"], 4663: ["native", "USDG"], 56: ["native", "USDC"], 57073: ["native", "USDC"], 143: ["native", "USDC"], 196: ["native", "USDC"], 5042: ["native"] },
      // Clanker v5's contracts on the networks that only this page uses (docs.clanker.world, read on 31 December 2026). "adapter" makes the creator's first buy; Ink has none listed.
      nets: {
        56: { factory: "0xcA111dcdd2cE924c3378d6514fDCbC46217bcA16", hook: "0xA8F0c64D5E5CF05379c13263EbdD03e8A835EACC", escrow: "0xFBB6e837A2eA96d6b4beb4788c2749Cf34A997e7", tokenDeployer: "0xE76c413b26c7006CF3ac747b46A8F05E0Ccf3287", adapter: "0xB23DCEC5F77abC6185c6a1535F1662A37e578689" },
        57073: { factory: "0xcA111dcdd2cE924c3378d6514fDCbC46217bcA16", hook: "0x9A935223eabd30b00fA680a5F3F8e7485e26aacC", escrow: "0xFBB6e837A2eA96d6b4beb4788c2749Cf34A997e7", tokenDeployer: "0xE76c413b26c7006CF3ac747b46A8F05E0Ccf3287" },
        // These three are not on the bridge page, so their settings are here. Sources: docs.monad.xyz, docs.arc.io, web3.okx.com/xlayer, read on 31 December 2026.
        143: { factory: "0xcA111dcdd2cE924c3378d6514fDCbC46217bcA16", hook: "0x58E0cE0ba45002DFF608e2f04C0B88075eD4aAcC", escrow: "0xFBB6e837A2eA96d6b4beb4788c2749Cf34A997e7", tokenDeployer: "0xE76c413b26c7006CF3ac747b46A8F05E0Ccf3287", adapter: "0xB23DCEC5F77abC6185c6a1535F1662A37e578689",
          net: { name: "Monad", rpc: "https://rpc.monad.xyz", scan: "https://monadscan.com", tokens: { MON: { address: "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE", dec: 18, name: "Monad" }, USDC: { address: "0x754704Bc059F8C67012fEd69BC8A327a5aafb603", dec: 6, name: "USD Coin" } } } },
        196: { factory: "0xcA111dcdd2cE924c3378d6514fDCbC46217bcA16", hook: "0x9A935223eabd30b00fA680a5F3F8e7485e26aacC", escrow: "0xFBB6e837A2eA96d6b4beb4788c2749Cf34A997e7", tokenDeployer: "0xE76c413b26c7006CF3ac747b46A8F05E0Ccf3287", adapter: "0xB23DCEC5F77abC6185c6a1535F1662A37e578689",
          net: { name: "X Layer", rpc: "https://rpc.xlayer.tech", scan: "https://www.oklink.com/xlayer", tokens: { OKB: { address: "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE", dec: 18, name: "OKB" }, USDC: { address: "0xB6CEceAB302E2E4948951eE7843FC24E92933061", dec: 6, name: "USD Coin" } } } },
        // Arc's own coin is USDC: 18 decimals as the coin, 6 as the token at 0x3600..., one shared balance. Its router accepts a deadline of at most 300 seconds.
        5042: { factory: "0xcA111dcdd2cE924c3378d6514fDCbC46217bcA16", hook: "0x565189a6780D1a50FC1792F64db8e4881119AaCC", escrow: "0xFBB6e837A2eA96d6b4beb4788c2749Cf34A997e7", tokenDeployer: "0xE76c413b26c7006CF3ac747b46A8F05E0Ccf3287", adapter: "0xB23DCEC5F77abC6185c6a1535F1662A37e578689", coinToken: { address: "0x3600000000000000000000000000000000000000", dec: 6 }, buySeconds: 290,
          net: { name: "Arc", rpc: "https://rpc.mainnet.arc.io", scan: "https://explorer.arc.io", tokens: { USDC: { address: "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE", dec: 18, name: "USD Coin, Arc's own coin" } } } },
      },
    },
    // "lp.tokens": meme and other tokens that only the Liquidity page lists, in alphabetical order. The rule, the same for all: on 27 December 2026
    // the pool held at least 50 ETH, the token was worth at least $3 million over all networks and traded at least $10,000 a day (DEX Screener), a deposit and a full
    // withdrawal worked on a copy of the network, and the name does not pose as a company. Being listed is not a recommendation. Changing the list needs the owner's yes.
    // Each chain names a "vault" and "more": Morpho Vaults V2 for the Earn page. Cropwell takes no fee there and has no contract in between.
    // Every one is listed by Morpho, run by a named firm, open to everyone, and gives notice before it can lend somewhere new (read by scripts/check-earn.js).
    // kinds: what stands behind the loans. "major" is Bitcoin and ETH, "mixed" adds smaller coins and synthetic dollars, "rwa" is real-world credit or tokenized stocks.
    chains: {
      4663: {
        // Sources: docs.robinhood.com/chain/connecting and docs.robinhood.com/chain/contracts
        name: "Robinhood Chain", rpc: "https://rpc.mainnet.chain.robinhood.com", scan: "https://robinhoodchain.blockscout.com",
        tokens: {
          ETH: { address: NATIVE, dec: 18, name: "Ether" },
          USDG: { address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", dec: 6, name: "Global Dollar, issued by Paxos" },
          WETH: { address: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73", dec: 18, name: "Wrapped Ether" },
        },
        // Address: envio.dev/blog/robinhood-chain-ecosystem and pharos.watch. Factory: api.morpho.org. Both are read on-chain by scripts/check-earn.js.
        vault: { address: "0xBeEff033F34C046626B8D0A041844C5d1A5409dd", factory: "0x0FBad98595b0186dA120E41f77C102beb49f803c", asset: "USDG", name: "Steakhouse USDG", id: "steakhouse-usdg", by: "Steakhouse Financial", kinds: ["mixed", "rwa"] },
        more: [{ address: "0x8c258F25fc6fBe3f01ccC828E2C3840A46a4a9A2", asset: "USDG", name: "Yearn Stonk USDG", id: "yearn-stonk-usdg", by: "Yearn", kinds: ["mixed", "rwa"], small: true }],
        lp: { manager: "0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3", factory: "0x1f7d7550B1b028f7571E69A784071F0205FD2EfA", pools: [
          { token: "USDG", fee: 500, address: "0x69BfaF19C9f377BB306a89aEd9F6B07e2c1a8d9a" },
          { token: "USDG", fee: 3000, address: "0xa9188730Fe85Be88ad499D7d52B099e800fB0334" },
          { token: "CASHCAT", fee: 10000, address: "0xA70fc67C9F69da90B63a0e4C05D229954574E313" },
          { token: "CASHCAT", fee: 3000, address: "0xd42A491087a15E5afd51FEb3606066Cc152d2b09" },
          { token: "cbBTC", fee: 3000, address: "0xD30e44aaE604B42a63f6F9A8109FD0408F35b9fb" },
          { token: "HMM", fee: 10000, address: "0x2b0D0183d017c58B924401cA8AC362f6E01F0E9e" },
          { token: "PONS", fee: 10000, address: "0x10CC6BD38112cAc182db90B6a71d8Bb5939526bA" },
          { token: "TENDIES", fee: 10000, address: "0x237609918F330ADD285b8bC5f8f2922283D1C4C5" },
          { token: "VIRTUAL", fee: 3000, address: "0x7a11bC7f32AEA2f81E83DA399C70315d9662869C" },
          { token: "VIRTUAL", fee: 500, address: "0x9cc8c4F6118419A27f113723F1DeA646685Be55F" },
        ], tokens: {
          CASHCAT: { address: "0x020bfC650A365f8BB26819deAAbF3E21291018b4", dec: 18, name: "Cash Cat" },
          cbBTC: { address: "0xCEC185eB182c47d1bA1EFc84e6959e18cd620Be4", dec: 8, name: "Coinbase Wrapped BTC" },
          HMM: { address: "0x7FE995a80075dF3Dc8Ae11A9b82c7FE4202CD87f", dec: 18, name: "Thinking Cat" },
          PONS: { address: "0x39dBED3a2bd333467115dE45665cC57F813C4571", dec: 18, name: "Pons" },
          TENDIES: { address: "0x45242320DBB855EeA8Fd36804C6487E10E97FCF9", dec: 18, name: "TENDIES (TendiesRH)" },
          VIRTUAL: { address: "0xc6911796042b15d7Fa4F6CDe69e245DdCd3d9c31", dec: 18, name: "Virtuals Protocol" },
        } },
        // "launch" addresses: docs.clanker.world/references/deployed-contracts and clanker-sdk 5.1.1. The page compares them with the factory's own answers.
        launch: { factory: "0xcA111dcdd2cE924c3378d6514fDCbC46217bcA16", hook: "0x565189a6780D1a50FC1792F64db8e4881119AaCC", escrow: "0xFBB6e837A2eA96d6b4beb4788c2749Cf34A997e7", tokenDeployer: "0xE76c413b26c7006CF3ac747b46A8F05E0Ccf3287", adapter: "0xB23DCEC5F77abC6185c6a1535F1662A37e578689" },
      },
      8453: {
        name: "Base", rpc: "https://mainnet.base.org", scan: "https://basescan.org",
        tokens: {
          ETH: { address: NATIVE, dec: 18, name: "Ether" },
          // developers.circle.com/stablecoins/usdc-contract-addresses
          USDC: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", dec: 6, name: "USD Coin, issued by Circle" },
          // basescan.org: a bridged version that Tether neither issues nor redeems
          USDT: { address: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", dec: 6, name: "Bridged Tether USD, not issued by Tether", bridged: true },
          // docs.base.org/base-chain/network-information/ecosystem-bridges
          cbBTC: { address: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", dec: 8, name: "Coinbase Wrapped BTC" },
          // developers.circle.com/stablecoins/eurc-contract-addresses
          EURC: { address: "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42", dec: 6, name: "Euro Coin, issued by Circle" },
          // docs.lido.fi/deployed-contracts
          wstETH: { address: "0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452", dec: 18, name: "Lido Wrapped Staked Ether" },
          // docs.rocketpool.net (Base) and Optimism's token list, which also has cbETH. Both came over Base's own bridge.
          cbETH: { address: "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22", dec: 18, name: "Coinbase Wrapped Staked ETH" },
          rETH: { address: "0xB6fe221Fe9EeF5aBa221c348bA20A1Bf5e73624c", dec: 18, name: "Rocket Pool ETH" },
          // docs.base.org/specifications/base-protocol/execution/predeploys
          WETH: { address: "0x4200000000000000000000000000000000000006", dec: 18, name: "Wrapped Ether" },
        },
        // Staked ETH on the Earn page. Staking here means swapping ETH for one of these tokens, and unstaking means swapping back.
        stake: [
          { id: "lido-wsteth", asset: "wstETH", name: "Lido wstETH", by: "Lido" },
          { id: "coinbase-cbeth", asset: "cbETH", name: "Coinbase cbETH", by: "Coinbase" },
          { id: "rocket-pool-reth", asset: "rETH", name: "Rocket Pool rETH", by: "Rocket Pool" },
        ],
        // Factory: labelled "Morpho: Vault V2 Factory" on basescan.org, also given by api.morpho.org.
        vault: { address: "0xbeef0e0834849aCC03f0089F01f4F1Eeb06873C9", factory: "0x4501125508079A99ebBebCE205DeC9593C2b5857", asset: "USDC", name: "Steakhouse Prime USDC", id: "steakhouse-prime-usdc", by: "Steakhouse Financial", kinds: ["major"] },
        more: [
          { address: "0x050cE30b927Da55177A4914EC73480238BAD56f0", asset: "USDC", name: "Gauntlet USDC Prime", id: "gauntlet-usdc-prime", by: "Gauntlet", kinds: ["major"] },
          { address: "0xbeef00f0A818894a2Cf111644A5098421611100E", asset: "WETH", name: "Steakhouse Prime ETH", id: "steakhouse-prime-eth", by: "Steakhouse Financial", kinds: ["major"] },
          { address: "0xFeFeC33668E22677c4762d0853d56245a800ff08", asset: "WETH", name: "Gauntlet WETH Balanced", id: "gauntlet-weth-balanced", by: "Gauntlet", kinds: ["major"] },
          { address: "0xbeef009F28cCf367444a9F79096862920e025DC1", asset: "EURC", name: "Steakhouse Prime EURC", id: "steakhouse-prime-eurc", by: "Steakhouse Financial", kinds: ["major"] },
          { address: "0xdbA76Bc542bb07538e046B40F2e8a215B409F7A8", asset: "cbBTC", name: "Moonwell Frontier cbBTC", id: "moonwell-frontier-cbbtc", by: "Anthias Labs", kinds: ["major"], small: true },
          { address: "0xbeeff7aE5E00Aae3Db302e4B0d8C883810a58100", asset: "USDC", name: "Steakhouse High Yield USDC", id: "steakhouse-high-yield-usdc", by: "Steakhouse Financial", kinds: ["mixed", "rwa"] },
          { address: "0x91C056B6d4311a743614FBc03ac32d4E6A2d3a3c", asset: "USDC", name: "Clearstar cbAssets Vault", id: "clearstar-cbassets", by: "Clearstar", kinds: ["mixed"] },
          { address: "0x116e1A65717A534B73EcB7d4F6543c65DBCd0E46", asset: "USDC", name: "Clearstar Base RWA", id: "clearstar-base-rwa", by: "Clearstar", kinds: ["rwa"] },
        ],
        lp: { manager: "0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1", factory: "0x33128a8fC17869897dcE68Ed026d694621f6FDfD", pools: [
          { token: "USDC", fee: 3000, address: "0x6c561B446416E1A00E8E93E221854d6eA4171372" },
          { token: "USDC", fee: 500, address: "0xd0b53D9277642d899DF5C87A3966A349A798F224" },
          { token: "cbBTC", fee: 500, address: "0x7AeA2E8A3843516afa07293a10Ac8E49906dabD1" },
          { token: "AAVE", fee: 3000, address: "0x2e86514CFd61Fb19c5cf2b879d536D273d6E693d" },
          { token: "BNKR", fee: 10000, address: "0xAEC085E5A5CE8d96A7bDd3eB3A62445d4f6CE703" },
          { token: "BRETT", fee: 10000, address: "0xBA3F945812a83471d709BCe9C3CA699A19FB46f7" },
          { token: "CLANKER", fee: 10000, address: "0xC1a6FBeDAe68E1472DbB91FE29B51F7a0Bd44F97" },
          { token: "DEGEN", fee: 3000, address: "0xc9034c3E7F58003E6ae0C8438e7c8f4598d5ACAA" },
          { token: "doginme", fee: 10000, address: "0xADE9BcD4b968EE26Bed102dd43A55f6A8c2416df" },
          { token: "DRB", fee: 10000, address: "0x5116773e18A9C7bB03EBB961b38678E45E238923" },
          { token: "MORPHO", fee: 3000, address: "0x2F42Df4aF5312B492E9d7F7b2110D9c7bf2D9e4F" },
          { token: "TOSHI", fee: 10000, address: "0x4b0Aaf3EBb163dd45F663b38b6d93f6093EBC2d3" },
          { token: "UNI", fee: 10000, address: "0xAb365f161Dd501473a1ff0D2ef0dCE94E7398839" },
          { token: "VVV", fee: 10000, address: "0x1D2bdB7117a5A7D7fE4c1d95681a92e4Df13bB69" },
        ], tokens: {
          AAVE: { address: "0x63706e401c06ac8513145b7687A14804d17f814b", dec: 18, name: "Aave Token" },
          BNKR: { address: "0x22aF33FE49fD1Fa80c7149773dDe5890D3c76F3b", dec: 18, name: "BankrCoin" },
          BRETT: { address: "0x532f27101965dd16442E59d40670FaF5eBB142E4", dec: 18, name: "Brett" },
          CLANKER: { address: "0x1bc0c42215582d5A085795f4baDbaC3ff36d1Bcb", dec: 18, name: "tokenbot" },
          DEGEN: { address: "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed", dec: 18, name: "Degen" },
          doginme: { address: "0x6921B130D297cc43754afba22e5EAc0FBf8Db75b", dec: 18, name: "doginme" },
          DRB: { address: "0x3ec2156D4c0A9CBdAB4a016633b7BcF6a8d68Ea2", dec: 18, name: "DebtReliefBot" },
          MORPHO: { address: "0xBAa5CC21fd487B8Fcc2F632f3F4E8D37262a0842", dec: 18, name: "Morpho Token" },
          TOSHI: { address: "0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4", dec: 18, name: "Toshi" },
          UNI: { address: "0xc3De830EA07524a0761646a6a4e4be0e114a3C83", dec: 18, name: "Uniswap" },
          VVV: { address: "0xacfE6019Ed1A7Dc6f7B508C02d1b04ec88cC21bf", dec: 18, name: "Venice Token" },
        } },
        launch: { factory: "0x572e88D3cD7f23E4241EB6ceDD96667271bF09A0", hook: "0x5E320eA6278107968C119942E57d876c5F922AcC", escrow: "0x5dd237d1f716C65426CCd2FAe82B95109825FA61", tokenDeployer: "0xc25FfE6374EdcCb5bFCcA3b9684046a426AbCE6A", adapter: "0xb1C24BF5dD08f8EEB948f6911ab253B482Ede544" },
      },
    },
    // ETH and WETH are the same asset; turning one into the other is not a swap.
    pairOk: (a, b) => a !== b && !(["ETH", "WETH"].includes(a) && ["ETH", "WETH"].includes(b)),
  };
  // Every vault with its network. The rest of the code sees one chosen vault as chain.vault.
  config.vaults = Object.entries(config.chains).flatMap(([chain, c]) => [c.vault, ...c.more || []].map((v) => ({ factory: c.vault.factory, ...v, chain })));
  config.stakes = Object.entries(config.chains).flatMap(([chain, c]) => (c.stake || []).map((s) => ({ ...s, chain, kinds: ["staking"], swap: true })));
  // One network of the launch page, or null: its contracts, its own coin and the assets a token can be paired with.
  config.launchNet = (id) => {
    const launch = Object.hasOwn(config.chains, id) ? config.chains[id].launch : Object.hasOwn(config.launch.nets, id) ? config.launch.nets[id] : null, net = launch && (launch.net || config.bridge.nets[id]); if (!net) return null;
    const coin = Object.keys(net.tokens)[0], all = { ...config.chains[id]?.tokens, ...net.tokens };
    return { ...net, id: String(id), coin, own: { sym: coin, dec: 18 }, launch, pairs: config.launch.pairs[id].map((k) => k === "native" ? { sym: coin, address: "0x0000000000000000000000000000000000000000", dec: 18, ...launch.coinToken, native: true } : { sym: k, address: all[k].address, dec: all[k].dec }) };
  };
  config.withVault = (v) => ({ ...config.chains[v.chain], vault: v });
  if (typeof module === "object") module.exports = config; else root.CWMainnet = config;
})(globalThis);
