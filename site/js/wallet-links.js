// A normal phone browser has no wallet in it. These links open the swap, earn, liquidity, bridge or launch page inside a wallet app's own browser, where one is present.
(function (root) {
  const onPhone = (agent) => /Android|iPhone|iPad|iPod/i.test(agent);
  // page: full address of the page to open. Sources: docs.metamask.com "Use deeplinks", web3.bitget.com/en/docs/reference/deeplink
  const links = (page) => [
    ["Bitget Wallet", "https://bkcode.vip?action=dapp&url=" + encodeURIComponent(page)],
    ["MetaMask", "https://link.metamask.io/dapp/" + page.replace(/^https:\/\//, "")],
    ["OKX Wallet", "https://web3.okx.com/download?deeplink=" + encodeURIComponent("okx://wallet/dapp/url?dappUrl=" + encodeURIComponent(page))],
    ["Base app / Coinbase Wallet", "https://go.cb-w.com/dapp?cb_url=" + encodeURIComponent(page)],
    ["Trust Wallet", "https://link.trustwallet.com/open_url?coin_id=60&url=" + encodeURIComponent(page)],
  ];
  if (typeof module === "object") { module.exports = { onPhone, links }; return; }
  const { L } = root.CW, here = () => location.origin + ({ "#earn": "/earn/", "#pool": "/pool/", "#bridge": "/bridge/", "#launch": "/launch/", "#futures": "/futures/" }[location.hash.split("/")[0]] || root.CW.tradePath());
  // Fills the dialog for a phone without a wallet.
  root.CWPhone = { on: () => onPhone(navigator.userAgent), show(box) {
    const page = here();
    box.innerHTML = `<h3>${L("Open in your wallet app", "在钱包应用中打开")}</h3><p style="margin-top:10px">${L("This browser has no wallet in it. Pick your wallet app: this page opens inside it, and you can connect there.", "此浏览器中没有钱包。请选择你的钱包应用，本页面会在其中打开，然后即可连接。")}</p>
      ${links(page).map(([name, href]) => `<a class="btn" href="${href}" rel="noreferrer">${name}</a>`).join("")}
      <p class="small" style="margin-top:16px">${L("Another wallet? Copy this address and open it in the browser inside your wallet app.", "使用其他钱包？请复制此地址，并在钱包应用的内置浏览器中打开。")}<br><b id="w-page" style="overflow-wrap:anywhere">${page}</b></p>
      <button class="btn ghost" data-copy>${L("Copy address", "复制地址")}</button><button class="btn ghost" data-x>${L("Close", "关闭")}</button>`;
    box.querySelector("[data-copy]").onclick = async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(page); b.textContent = L("Copied", "已复制"); } catch { getSelection().selectAllChildren(box.querySelector("#w-page")); b.textContent = L("Select the address above and copy it", "请选中上方地址并复制"); } };
    box.querySelector("[data-x]").onclick = () => box.close(); box.showModal();
  } };
})(globalThis);
