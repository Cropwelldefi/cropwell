// Uses the real futures page against an imitation of Hyperliquid: connect, switch on trading, open, set stops, cancel, close, and what must be refused.
// The imitation checks each signature and who may sign what. No real funds; the wallet is made for this run only.
// Needs a built site. Usage: node scripts/try-futures.js   (SHOTS=folder saves pictures)
const { spawn } = require("child_process"), { chromium } = require("playwright"), ethers = require("../protocol/node_modules/ethers"), config = require("../site/js/mainnet-config.js"), H = require("../site/js/mainnet-hl.js");
const X = config.perps, PORT = 4390, need = (ok, why) => { if (!ok) throw new Error(why); }, low = (a) => a.toLowerCase();
const coins = [["BTC", 5, 40, 97000], ["ETH", 4, 25, 3400], ["DOGE", 0, 10, 0.18342]];

function exchange(user, { rich = true, builder = 0, mode = "default" } = {}) {
  const E = { user, sent: [], pos: null, orders: [], lev: { type: "cross", value: 20 }, free: rich ? 1000 : 0, approved: 0, keys: {}, mark: 97000, next: null, oid: 100 };
  const book = (name) => { const c = coins.find((x) => x[0] === name), m = name === "BTC" ? E.mark : c[3], lv = (s) => Array.from({ length: 20 }, (_, i) => ({ px: H.price(m * (1 + s * (i + 1) * 0.00012), c[1]), sz: String((0.4 + ((i * 7) % 5) * 0.31) * 97000 / m).slice(0, 8), n: 3 })); return { coin: name, time: Date.now(), levels: [lv(-1), lv(1)] }; };
  const ctxs = () => coins.map(([n, , , p]) => ({ funding: "0.0000125", openInterest: String(2e9 / p), prevDayPx: String(p * 0.985), dayNtlVlm: String(3e9 / (coins.findIndex((c) => c[0] === n) + 1)), markPx: String(n === "BTC" ? E.mark : p), midPx: String(p), oraclePx: String(p), premium: "0" }));
  const candles = ({ coin, interval }) => { const step = { "5m": 3e5, "15m": 9e5, "1h": 36e5, "4h": 144e5, "1d": 864e5 }[interval], m = coins.find((c) => c[0] === coin)[3], end = Math.floor(Date.now() / step) * step; let p = m, s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 300 }, () => { const c = p; p /= 1 + (r() - 0.488) * 0.006; return [p, c]; }).reverse().map(([o, p], i) => { return { t: end - (299 - i) * step, T: 0, s: coin, i: interval, o: String(o), c: String(p), h: String(Math.max(o, p) * (1 + r() * 0.002)), l: String(Math.min(o, p) * (1 - r() * 0.002)), v: String(r() * 100), n: 5 }; }); };
  const info = (q) => { const mine = q.user && low(q.user) === low(user); return ({
    metaAndAssetCtxs: () => [{ universe: coins.map(([name, szDecimals, maxLeverage]) => ({ name, szDecimals, maxLeverage, marginTableId: maxLeverage })), marginTables: [], collateralToken: 0 }, ctxs()], candleSnapshot: () => candles(q.req), l2Book: () => book(q.coin),
    clearinghouseState: () => ({ marginSummary: { accountValue: String(mine ? E.free + (E.pos ? 50 : 0) : builder) }, assetPositions: mine && E.pos ? [{ type: "oneWay", position: E.pos }] : [], withdrawable: String(mine ? E.free : 0), time: 0 }), frontendOpenOrders: () => E.orders,
    activeAssetData: () => ({ user: q.user, coin: q.coin, leverage: E.lev, maxTradeSzs: ["1", "1"], availableToTrade: [String(E.free), String(E.free)], markPx: "1" }), userFees: () => ({ userCrossRate: "0.00045", userAddRate: "0.00015" }), maxBuilderFee: () => E.approved, userAbstraction: () => mode, spotClearinghouseState: () => ({ balances: [{ coin: "USDC", total: "40", hold: "15.005" }] }) })[q.type](); };
  const okay = (statuses) => ({ status: "ok", response: statuses ? { type: "order", data: { statuses } } : { type: "default" } });
  // Works out who signed, the way Hyperliquid does.
  const from = (data, s) => low(ethers.verifyTypedData(...data, ethers.Signature.from(s)));
  function act({ action: a, nonce, signature, expiresAfter }) {
    E.sent.push(a); need(Math.abs(nonce - Date.now()) < 60000, "odd nonce");
    if (a.type === "withdraw3") { need(a.time === nonce && a.hyperliquidChain === "Mainnet" && !expiresAfter, "badly formed withdrawal"); need(from(H.plainData(a), signature) === low(user), "a withdrawal was not signed by the wallet"); need(a.destination === low(user), "withdraws to another address"); if (E.next) { const e = E.next; E.next = null; return { status: "err", response: e }; } E.free -= Number(a.amount); return okay(); }
    if (["approveAgent", "approveBuilderFee"].includes(a.type)) {
      need(a.nonce === nonce && a.hyperliquidChain === "Mainnet" && !expiresAfter, "badly formed approval"); need(from(H.plainData(a), signature) === low(user), "an approval was not signed by the wallet");
      if (a.type === "approveBuilderFee") { need(a.builder === low(config.fee.recipient) && a.maxFeeRate === "0.05%", "wrong fee or address"); E.approved = 50; } else E.keys[a.agentAddress] = Number(a.agentName.match(/^cropwell valid_until (\d+)$/)[1]);
      return okay();
    }
    const signer = from(H.orderData(ethers, "Mainnet", a, nonce, expiresAfter), signature); need(E.keys[signer] > Date.now(), "signed by an unknown key"); need(E.keys[signer] <= Date.now() + 7 * 864e5, "the key lasts too long");
    if (E.next) { const e = E.next; E.next = null; if (e === "hang") return null; return okay([{ error: e }]); }
    if (a.type === "updateLeverage") { need(a.isCross === false, "not isolated"); E.lev = { type: "isolated", value: a.leverage, rawUsd: "0" }; return okay(); }
    if (a.type === "cancel") { E.orders = E.orders.filter((o) => o.oid !== a.cancels[0].o); return okay(["success"]); }
    need(a.type === "order", "unexpected action " + a.type); const [o, ...stops] = a.orders, name = coins[o.a][0];
    if (a.builder) need(E.approved >= a.builder.f && builder >= 100, "fee without approval"); need(stops.every((s) => s.r && s.b !== o.b), "a stop that is not reduce-only");
    const rest = (x, type) => { E.orders.push({ coin: name, side: x.b ? "B" : "A", sz: x.s, limitPx: x.p, triggerPx: x.t.trigger?.triggerPx || "0", isTrigger: !!x.t.trigger, orderType: type, oid: ++E.oid }); return E.oid; };
    if (o.t.limit.tif === "Gtc") return okay([{ resting: { oid: rest(o, "Limit") } }]);
    const best = Number(book(name).levels[o.b ? 1 : 0][0].px); need(o.b ? o.p >= best : o.p <= best, "the limit does not reach the market"); need(Math.abs(o.p / best - 1) < 0.0102, "the limit is too far away");
    if (o.r) { need(E.pos && o.s === E.pos.szi.replace("-", "") && o.b === (E.pos.szi[0] === "-"), "closes the wrong amount"); E.pos = null; }
    else { const v = o.s * best; E.free -= v / E.lev.value; E.pos = { coin: name, szi: (o.b ? "" : "-") + o.s, leverage: E.lev, entryPx: String(best), positionValue: String(v), unrealizedPnl: "1.27", returnOnEquity: "0.025", liquidationPx: String(best * (o.b ? 0.985 : 1.015)), marginUsed: String(v / E.lev.value), maxLeverage: 40, cumFunding: {} }; stops.forEach((s) => rest(s, s.t.trigger.tpsl === "tp" ? "Take Profit Market" : "Stop Market")); }
    return okay([{ filled: { totalSz: o.s, avgPx: String(best), oid: ++E.oid } }, ...stops.map(() => "waitingForTrigger")]);
  }
  return Object.assign(E, { info, act, book, ctxs });
}

async function visit(browser, { lang = "en", size = { width: 1440, height: 1000 }, region = { futures: true, known: true }, smart = false, open = true, ...opts } = {}) {
  const w = ethers.Wallet.createRandom(), ex = exchange(w.address, opts), problems = [], asked = [], writes = [], context = await browser.newContext({ viewport: size, deviceScaleFactor: 2 }), page = await context.newPage(); page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => problems.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/fonts\.g|ERR_(TUNNEL|FAILED|ABORTED|NAME|CONNECTION|INTERNET)/.test(m.text() + m.location().url)) problems.push(m.text()); });
  await page.route("**/api/swap?**", (r) => r.fulfill({ json: r.request().url().includes("region") ? region : { ready: true } }));
  // Each run says whether trading is open, whatever the released setting is.
  await page.route("**/js/mainnet-config.js*", async (r) => { const t = await (await r.fetch()).text(), body = t.replace(/^( +open: )(true|false),$/m, `$1${open},`); need(/^ +open: (true|false),$/m.test(t), "the futures switch was not found"); return r.fulfill({ body, contentType: "text/javascript" }); });
  await page.exposeFunction("wrote", (k) => { writes.push(k); });
  await page.route(X.http + "/**", (r) => { const q = r.request().postDataJSON(), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ headers }); try { const x = r.request().url().endsWith("/info") ? ex.info(q) : ex.act(q); return x != null ? r.fulfill({ json: x, headers }) : r.abort(); } catch (e) { problems.push("exchange: " + e.message); return r.abort(); } });
  await page.routeWebSocket(X.ws, (s) => s.onMessage((t) => { const { method, subscription: q } = JSON.parse(t); if (method !== "subscribe") return; if (q.type === "l2Book") s.send(JSON.stringify({ channel: "l2Book", data: ex.book(q.coin) })); if (q.type === "trades") { const b = ex.book(q.coin); s.send(JSON.stringify({ channel: "trades", data: b.levels.flat().slice(0, 24).map((l, i) => ({ coin: q.coin, side: i % 3 ? "B" : "A", px: l.px, sz: l.sz, time: Date.now() - i * 1700 })) })); } }));
  await page.exposeFunction("ask", async (method, params) => { asked.push(method); if (/accounts/i.test(method)) return [w.address]; if (method === "eth_chainId") return "0x2105"; if (method === "eth_signTypedData_v4") { const d = JSON.parse(params[1]); need(Number(d.domain.chainId) === 8453, "the wallet would refuse this network"); const { EIP712Domain, ...types } = d.types; return w.signTypedData(d.domain, types, d.message); } if (method === "eth_call") { const t = Object.values(config.chains[8453].tokens).find((t) => low(t.address) === low(params[0].to)); return ethers.toBeHex(params[0].data === "0x313ce567" ? t?.dec ?? 0 : 0, 32); } if (method === "eth_getBalance") return "0x0"; if (method === "eth_getCode") return smart ? "0x6001" : "0x"; return null; });
  await page.addInitScript((l) => { localStorage.setItem("cw-lang", l); localStorage.setItem("cw-main", "8453"); const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { window.wrote(k); return set.call(this, k, v); }; window.ethereum = { on() {}, request: ({ method, params }) => window.ask(method, params) }; }, lang);
  await page.goto(`http://127.0.0.1:${PORT}/#futures`); await page.locator("#x-live.on").waitFor();
  const shot = (name, full) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: !!full });
  const connect = async () => { await page.locator("#m-wallet").click(); await page.locator("#pick [data-w]").click(); await page.waitForFunction(() => document.querySelector("#x-free")?.textContent.includes("$")); };
  const steps = () => page.locator("#m-log .ok, #m-log .bad").count(), done = (n) => page.waitForFunction((k) => document.querySelectorAll("#m-log .ok, #m-log .bad").length === k && !/Working|处理中/.test(document.querySelector("#x-go").textContent), n);
  const press = async (sel, tick) => { const n = await steps(); if (sel) await page.locator(sel).first().click(); if (tick) await page.locator("#x-sure").check(); await page.locator("#pick[open] [data-ok]").click(); await done(n + 1); return page.locator("#m-log li").first().innerText(); };
  const switchOn = async () => { await connect(); const t = await press("#x-go"); need(/Done|完成/.test(t), "switch on: " + t); };
  return { page, ex, asked, writes, shot, connect, press, switchOn, problems, done: async () => { need(!problems.length, problems.join(" | ")); await context.close(); } };
}

const tests = {
  "opens, protects and closes a position": async (b) => {
    const v = await visit(b), { page, ex } = v; await v.switchOn(); need(ex.sent.length === 1 && ex.sent[0].type === "approveAgent", "more than one approval");
    await page.fill("#x-usd", "500"); await page.locator("#x-lev").fill("10"); await page.locator("#x-bracket").check(); await page.fill("#x-tp", "99000"); await page.fill("#x-sl", "95000"); await v.shot("futures-form");
    await page.locator("#x-go").click(); await page.locator("#pick[open]").waitFor(); need(await page.locator("#pick [data-ok]").isDisabled(), "can be sent without the warning"); await v.shot("futures-review");
    const t = await v.press(null, true); need(/Filled 0\.00515/.test(t), t); need(ex.sent.map((a) => a.type).join() === "approveAgent,updateLeverage,order", ex.sent.map((a) => a.type).join());
    const o = ex.sent[2]; need(o.grouping === "normalTpsl" && o.orders.length === 3 && !o.builder && ex.lev.value === 10, "wrong order " + JSON.stringify(o));
    need(/BTC/.test(await page.locator("#x-list").innerText()) && await page.locator("#x-lev").isDisabled(), "the position is not shown"); await v.shot("futures-position", true);
    await page.locator("[data-tab=ord]").click(); need(await page.locator("[data-cancel]").count() === 2, "stops are not listed"); await page.locator("[data-cancel]").first().click(); await page.waitForFunction(() => document.querySelectorAll("[data-cancel]").length === 1);
    await page.locator("[data-tab=pos]").click(); need(/Filled/.test(await v.press("[data-close-pos]")), "not closed"); need(ex.pos === null, "still open"); await v.done();
  },
  "short with a limit, and the owner's fee once its address qualifies": async (b) => {
    const v = await visit(b, { builder: 150 }), { page, ex } = v; await v.switchOn(); await page.locator("[data-side=sell]").click(); await page.locator("[data-kind=limit]").click(); await page.fill("#x-px", "98000.4"); await page.fill("#x-usd", "200");
    await page.locator("#x-go").click(); need(/0\.05%/.test(await page.locator("#pick").innerText()), "the fee is not shown"); const t = await v.press(null, true); need(/waiting in the book/.test(t), "not resting: " + t + v.problems);
    need(ex.sent.map((a) => a.type).join() === "approveAgent,approveBuilderFee,updateLeverage,order", "wrong steps"); const o = ex.sent[3]; need(!o.orders[0].b && o.orders[0].p === "98000" && o.builder.f === 50, "wrong order " + JSON.stringify(o)); await v.done();
  },
  "stops bad orders before they are sent": async (b) => {
    const v = await visit(b), { page, ex } = v; await v.switchOn(); const why = async (text) => { need(await page.locator("#x-go").isDisabled(), "allowed: " + text); need(new RegExp(text).test(await page.locator("#x-hint").innerText()), `${text} / ${await page.locator("#x-hint").innerText()}`); };
    await page.fill("#x-usd", "5"); await why("smallest"); await page.fill("#x-usd", "9000"); await why("free on Hyperliquid"); await page.fill("#x-usd", "100"); await page.locator("#x-lev").fill("40"); await page.locator("#x-bracket").check(); await page.fill("#x-sl", "94000"); await why("before this stop"); await page.fill("#x-sl", "abc"); await why("numbers");
    await page.locator("#x-bracket").uncheck(); await page.locator("#x-lev").fill("1"); await page.fill("#x-usd", "900000000"); await why("free on|Too large"); need(ex.sent.length === 1, "something was sent"); await v.done();
  },
  "a refusal and a lost answer are reported as they are": async (b) => {
    const v = await visit(b), { page, ex } = v; await v.switchOn(); await page.fill("#x-usd", "100"); await page.locator("#x-go").click(); ex.lev = { type: "isolated", value: 2 }; ex.next = "Insufficient margin to place order. asset=0"; let t = await v.press(null, true); need(/Not enough free margin|refused/.test(t), t);
    ex.next = "hang"; await page.locator("#x-go").click(); t = await v.press(null, true); need(/do not know whether/.test(t), t); need(ex.pos === null, "a position appeared"); v.problems.length = 0; await v.done();
  },
  "blocked places can close but not open": async (b) => {
    const v = await visit(b, { region: { futures: false, known: true } }), { page } = v; await v.connect(); await page.waitForFunction(() => /where you are/.test(document.querySelector("#x-hint").textContent)); need(await page.locator("#x-go").isDisabled(), "can open"); await v.done();
  },
  "an expired key is not used": async (b) => {
    const v = await visit(b), { page, ex } = v; await v.switchOn(); await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith("cw-perp-key")), o = JSON.parse(localStorage[k]); o.until = Date.now() - 1; localStorage[k] = JSON.stringify(o); }); await page.reload(); await page.locator("#x-live.on").waitFor(); await v.connect();
    need(/Switch on trading/.test(await page.locator("#x-go").innerText()), "the old key is still on"); need(await page.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith("cw-perp-key"))), "the old key was kept"); need(ex.sent.length === 1, "sent something"); await v.done();
  },
  "withdraws to the user's own wallet only": async (b) => {
    const v = await visit(b, { region: { futures: false, known: true } }), { page, ex } = v; await v.connect(); await page.locator("#x-wd").click(); const ok = page.locator("#pick [data-ok]"); await page.fill("#x-out", "1.5"); need(await ok.isDisabled(), "below the minimum"); await page.fill("#x-out", "1000.01"); need(await ok.isDisabled(), "above the balance"); await page.fill("#x-out", "15.999");
    const text = await page.locator("#pick").innerText(); need(low(text).includes(low(ex.user)) && /\$14\.99/.test(text) && /Arbitrum One/.test(text), text); need(await page.locator("#pick input").count() === 1, "more than one field"); await v.shot("futures-withdraw"); let t = await v.press(null); need(/Accepted/.test(t), t); need(ex.sent.length === 1 && ex.sent[0].amount === "15.99", JSON.stringify(ex.sent));
    await page.locator("#x-wd").click(); await page.locator("#x-all").click(); need(await page.locator("#x-out").inputValue() === "984.01", "max is " + await page.locator("#x-out").inputValue()); ex.next = "Insufficient balance for withdrawal."; t = await v.press(null); need(/refused it: Insufficient/.test(t), t); await v.done();
    const u = await visit(b, { mode: "unifiedAccount" }); await u.connect(); await u.page.locator("#x-wd").click(); await u.page.locator("#x-all").click(); need(await u.page.locator("#x-out").inputValue() === "24.99", "wrong one-balance amount"); await u.done();
    const s = await visit(b, { smart: true }); await s.connect(); await s.page.locator("#x-wd").click(); await s.page.waitForFunction(() => /smart contract/.test(document.querySelector("#x-hint").textContent)); need(!s.ex.sent.length, "sent"); await s.done();
  },
  "while trading is closed nothing is signed, sent or stored": async (b) => {
    for (const [lang, size, says] of [["en", { width: 1440, height: 1000 }, /Trading is not open yet/], ["zh", { width: 390, height: 844 }, /交易尚未开放/]]) {
      const v = await visit(b, { open: false, lang, size }), { page, ex } = v; need(says.test(await page.locator("#mainnet .note").first().innerText()), "the page does not say it"); need(await page.locator("#x-price").innerText() !== "–", "no price"); await v.shot("futures-closed-" + lang);
      ex.pos = { coin: "BTC", szi: "0.005", leverage: { type: "isolated", value: 2 }, entryPx: "97000", positionValue: "485", unrealizedPnl: "1", returnOnEquity: "0.01", liquidationPx: "50000", marginUsed: "242", maxLeverage: 40, cumFunding: {} };
      // A key left from an earlier visit must not be used either.
      await page.evaluate(([k, x]) => localStorage.setItem(k, x), ["cw-perp-key-" + low(ex.user), JSON.stringify({ secret: "0x" + "01".repeat(32), address: "0x" + "11".repeat(20), until: Date.now() + 864e5, user: low(ex.user) })]); v.writes.length = 0;
      await v.connect(); await page.locator("[data-close-pos]").waitFor(); await page.fill("#x-usd", "100");
      // Every button is forced, also the disabled and hidden ones, as a visitor with the browser's tools could.
      await page.evaluate(() => { for (const s of ["#x-go", "#x-wd", "[data-close-pos]"]) { const e = document.querySelector(s); e.disabled = false; e.hidden = false; e.click(); } }); await page.waitForTimeout(400);
      need(!await page.locator("#pick[open]").count(), "a dialog opened"); need(!ex.sent.length, "something was sent"); need(!v.asked.some((m) => /sign|send/i.test(m)), "the wallet was asked: " + v.asked.join()); need(!v.writes.some((k) => /key/.test(k)), "a key was stored"); need(await page.locator("#x-go").isDisabled() || says.test(await page.locator("#x-go").innerText()), "the button looks open"); await v.done();
    }
  },
  "an empty account is told where to deposit": async (b) => { const v = await visit(b, { rich: false }); await v.connect(); await v.page.locator("#x-fund").waitFor(); await v.done(); },
  "phone, in Chinese": async (b) => {
    const v = await visit(b, { lang: "zh", size: { width: 390, height: 844 } }), { page } = v; await v.switchOn(); await page.fill("#x-usd", "300"); await v.press("#x-go", true); await v.shot("futures-phone-zh", true);
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "wider than the phone"); await page.locator("#x-coin").click(); await page.fill("#x-find", "doge"); await v.shot("futures-markets"); await page.locator("[data-c=DOGE]").click(); await page.waitForFunction(() => /0\.18/.test(document.querySelector("#x-price").textContent)); await v.done();
  },
};
(async () => {
  const serve = spawn(process.execPath, [__dirname + "/serve.js"], { env: { ...process.env, PORT }, stdio: "ignore" }), browser = await chromium.launch(); let bad = 0; await new Promise((r) => setTimeout(r, 700));
  const all = Object.entries(tests);
  for (let i = 0; i < all.length; i += 3) await Promise.all(all.slice(i, i + 3).map(([name, f]) => f(browser).then(() => console.log("ok  ", name), (e) => { bad++; console.log("FAIL", name + ":", e.message.slice(0, 600)); })));
  await browser.close(); serve.kill(); process.exit(bad ? 1 : 0);
})();
