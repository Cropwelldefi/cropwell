// A small candle chart on a canvas: price, volume, the last price and the user's own levels.
(function (root) {
  const at = new WeakMap();
  function draw(el, { candles, step, format, locale, lines }) {
    const w = el.clientWidth, h = el.clientHeight, k = devicePixelRatio || 1, g = el.getContext("2d"), css = getComputedStyle(document.documentElement), col = (n) => css.getPropertyValue(n).trim();
    if (!w || !h) return; if (el.width !== Math.round(w * k) || el.height !== Math.round(h * k)) { el.width = Math.round(w * k); el.height = Math.round(h * k); }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.font = "12px Archivo, system-ui, sans-serif"; g.textBaseline = "middle";
    if (!candles.length) { g.fillStyle = col("--mute"); g.textAlign = "center"; g.fillText("…", w / 2, h / 2); at.delete(el); return; }
    const right = 66, bottom = 24, volume = 46, plot = h - bottom - volume, room = Math.max(20, Math.floor((w - right) / 8)), list = candles.slice(-room).map((c) => ({ t: c.t, o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: +c.v })), wide = (w - right) / room;
    let lo = Math.min(...list.map((c) => c.l)), hi = Math.max(...list.map((c) => c.h)); const pad = (hi - lo || hi * 0.01) * 0.08; lo -= pad; hi += pad;
    const y = (p) => 8 + (plot - 16) * (1 - (p - lo) / (hi - lo)), x = (i) => (i + room - list.length + 0.5) * wide, most = Math.max(...list.map((c) => c.v)) || 1;
    g.lineWidth = 1; g.textAlign = "left"; const rows = Math.max(3, Math.round(plot / 70));
    for (let i = 0; i <= rows; i++) { const p = lo + (hi - lo) * (i + 0.5) / (rows + 1), yy = Math.round(y(p)) + 0.5; g.strokeStyle = col("--tint"); g.beginPath(); g.moveTo(0, yy); g.lineTo(w - right, yy); g.stroke(); g.fillStyle = col("--mute"); g.fillText(format(Number(p.toPrecision(6))), w - right + 8, yy); }
    g.textAlign = "center"; const every = Math.ceil(92 / wide);
    list.forEach((c, i) => {
      if (i % every === Math.floor(every / 2) && x(i) > 30 && x(i) < w - right - 20) { const d = new Date(c.t); g.fillStyle = col("--mute"); g.fillText(step >= 144e5 ? d.toLocaleDateString(locale, { month: "short", day: "numeric" }) : d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false }), x(i), h - bottom / 2); }
      const up = c.c >= c.o, body = Math.max(1, wide * 0.64); g.fillStyle = g.strokeStyle = col(up ? "--act" : "--bad");
      g.globalAlpha = 0.22; g.fillRect(x(i) - body / 2, h - bottom - (volume - 8) * c.v / most, body, (volume - 8) * c.v / most); g.globalAlpha = 1;
      g.beginPath(); g.moveTo(x(i), y(c.h)); g.lineTo(x(i), y(c.l)); g.stroke(); const top = y(Math.max(c.o, c.c)), tall = Math.max(1, Math.abs(y(c.o) - y(c.c)));
      // Hollow when the price rose, solid when it fell, so the two differ without colour.
      if (up && body > 3) { g.fillStyle = col("--card"); g.fillRect(x(i) - body / 2, top, body, tall); g.strokeRect(x(i) - body / 2, top, body, tall); } else g.fillRect(x(i) - body / 2, top, body, tall);
    });
    const now = list.at(-1), mark = (p, color, text) => {
      if (p < lo || p > hi) return; const yy = y(p); g.strokeStyle = g.fillStyle = color; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(0, yy); g.lineTo(w - right, yy); g.stroke(); g.setLineDash([]);
      g.fillRect(w - right, yy - 10, right, 20); g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText(format(p), w - right + 8, yy); if (text) { g.fillStyle = color; g.fillText(text, 8, yy - 9); } };
    for (const l of lines) mark(l.at, col(l.bad ? "--red" : "--dark"), l.text); mark(now.c, col(now.c >= now.o ? "--act" : "--bad"));
    const s = at.get(el) || {}; at.set(el, { ...s, list, pick: (px) => { const i = Math.floor(px / wide) - (room - list.length); return list[i] ? i : null; } });
    if (s.on != null && list[s.on]) { g.strokeStyle = col("--mute"); g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x(s.on), 0); g.lineTo(x(s.on), h - bottom); g.stroke(); g.setLineDash([]); }
  }
  // Tells the page which candle is under the pointer.
  function hover(el, tell, redraw) {
    const move = (e) => { const s = at.get(el); if (!s?.pick) return; const i = s.pick(e.clientX - el.getBoundingClientRect().left); at.set(el, { ...s, on: i }); tell(i == null ? null : s.list[i]); redraw(); };
    el.onpointermove = el.onpointerdown = move; el.onpointerleave = () => { const s = at.get(el); if (s) { at.set(el, { ...s, on: null }); tell(null); redraw(); } };
  }
  root.CWChart = { draw, hover };
})(globalThis);
