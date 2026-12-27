// Page shell: language and hash routing.
{
  const $ = (s) => document.querySelector(s), store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const CW = window.CW = { lang: store.get("cw-lang") === "zh" ? "zh" : "en", store, L: (en, zh) => CW.lang === "zh" ? zh : en, listeners: [] };
  const L = CW.L;

  const nodes = [...document.querySelectorAll("[data-zh]")].map((el) => [el, el.textContent, el.dataset.zh]);
  function setLang(lang) {
    CW.lang = lang; store.set("cw-lang", lang);
    document.documentElement.lang = lang === "zh" ? "zh-Hans" : "en";
    for (const [el, en, zh] of nodes) el.textContent = lang === "zh" ? zh : en;
    $("#lang-en").setAttribute("aria-pressed", lang === "en"); $("#lang-zh").setAttribute("aria-pressed", lang === "zh");
    CW.listeners.forEach((f) => f());
  }
  $("#lang-en").onclick = () => setLang("en"); $("#lang-zh").onclick = () => setLang("zh");

  let loadingMain, loadingStats, loadingTokens;
  const loaded = {};
  // A file must run only once.
  const script = (src) => loaded[src] ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { delete loaded[src]; no(new Error("Could not load " + src)); }; document.body.append(s); });
  CW.script = script;
  // Downloads all files at once and runs them one after the other, because later ones need the earlier ones.
  const scripts = (list) => {
    for (const href of list) if (!loaded[href]) document.head.append(Object.assign(document.createElement("link"), { rel: "preload", as: "script", href }));
    return list.reduce((p, s) => p.then(() => script(s)), Promise.resolve());
  };
  function route() {
    // Old links to the removed practice pages.
    if (["#swap", "#trade"].includes(location.hash)) return location.replace("#mainnet");
    const h = location.hash.slice(1).split("/")[0] || "home", main = ["mainnet", "earn", "pool", "bridge", "launch", "futures"].includes(h), terms = h === "tokenomics", agent = h === "agent", stats = h === "stats", tokens = h === "tokens";
    $("#site").hidden = main || terms || agent || stats || tokens; $("#agent").hidden = !agent; $("#mainnet").hidden = !main; $("#tokenomics").hidden = !terms; $("#stats").hidden = !stats; $("#tokens").hidden = !tokens;
    $("#notice-real").hidden = !main;
    if (main) {
      scrollTo(0, 0);
      if (CW.showMainnet) return CW.showMainnet();
      loadingMain ||= scripts(["vendor/ethers.js", "js/wallet-links.js", "js/mainnet-config.js", "js/mainnet-link.js", "js/mainnet-token.js", "js/mainnet-verify.js", "js/mainnet-vault.js", "js/mainnet-lp.js", "js/mainnet-route.js", "js/mainnet-launch.js", "js/mainnet.js", "js/mainnet-rates.js", "js/mainnet-earn.js", "js/mainnet-pool.js", "js/mainnet-bridge.js", "js/mainnet-launchpad.js", "js/mainnet-hl.js", "js/chart.js", "js/mainnet-futures.js"])
        .then(route).catch(() => { loadingMain = null; $("#mainnet").textContent = L("This page could not be loaded. Reload to try again.", "页面加载失败，请刷新重试。"); });
      return;
    }
    if (stats) {
      scrollTo(0, 0);
      if (CW.showStats) return CW.showStats();
      loadingStats ||= scripts(["js/mainnet-config.js", "js/stats.js"]).then(route).catch(() => { loadingStats = null; $("#st-list").textContent = L("This page could not be loaded. Reload to try again.", "页面加载失败，请刷新重试。"); });
      return;
    }
    if (tokens) {
      if (!location.hash.includes("/") || !CW.showTokens) scrollTo(0, 0);
      if (CW.showTokens) return CW.showTokens();
      loadingTokens ||= scripts(["js/mainnet-config.js", "js/mainnet-token.js", "js/token-rules.js", "js/tokens.js"]).then(route).catch(() => { loadingTokens = null; $("#tk-list").textContent = L("This page could not be loaded. Reload to try again.", "页面加载失败，请刷新重试。"); });
      return;
    }
    const part = h === "home" ? null : $("#site #" + CSS.escape(h));
    if (part) part.scrollIntoView(); else scrollTo(0, 0);
  }
  addEventListener("hashchange", route);

  // The address to give an AI app, on whichever address this site is open.
  if (location.protocol === "https:") $("#mcp-url").textContent = location.origin + "/mcp";
  $("#mcp-copy").onclick = async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText($("#mcp-url").textContent); b.textContent = L("Copied", "已复制"); } catch { getSelection().selectAllChildren($("#mcp-url")); b.textContent = L("Select the address and copy it", "请选中地址并复制"); } };

  setLang(CW.lang); route();
}
