// Moving around on a phone: the bottom dock, the menu sheet and a short transaction message.
{
  const $ = (s) => document.querySelector(s), more = $("#more"), toast = $("#toast"), box = $("#mainnet");

  function mark() {
    const h = location.hash.slice(1).split("/")[0] || "home";
    document.body.classList.toggle("on-mainnet", h === "mainnet");
    toast.hidden = true;
    for (const a of document.querySelectorAll(".dock a, #more a")) {
      if (a.hash === "#" + h) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
  }
  addEventListener("hashchange", mark); mark();

  document.querySelectorAll("[data-menu]").forEach((b) => { b.onclick = () => more.showModal(); });
  more.onclick = (e) => { if (e.target === more || e.target.closest("a, [data-close]")) more.close(); };

  // These screens list every transaction step under the form. On a phone that list is off screen, so repeat the newest step.
  let timer, last = "";
  new MutationObserver(() => {
    const steps = box.querySelectorAll(".log li"), name = steps[0]?.querySelector("b"), state = steps[0]?.querySelector("span");
    const now = steps.length ? [steps.length, name.textContent, state.textContent].join("\n") : "";
    if (now === last) return;
    last = now;
    if (box.hidden) return;
    clearTimeout(timer); toast.hidden = !now;
    if (!now) return;
    toast.className = state.className;
    toast.replaceChildren(Object.assign(document.createElement("b"), { textContent: name.textContent }), Object.assign(document.createElement("span"), { textContent: state.textContent }));
    if (state.className) timer = setTimeout(() => { toast.hidden = true; }, 6000);
  }).observe(box, { childList: true, subtree: true });
  toast.onclick = () => { toast.hidden = true; box.querySelector(".log")?.scrollIntoView({ block: "center" }); };
}
