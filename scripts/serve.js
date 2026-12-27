const http = require("http"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "../site");
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml" };
// Same security headers as the host, so problems show up locally.
const headers = Object.fromEntries(fs.readFileSync(path.join(root, "_headers"), "utf8").split("\n").slice(1).filter(Boolean).map((l) => { const i = l.indexOf(":"); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]; }));
const port = Number(process.env.PORT || 4173);
http.createServer(async (q, r) => {
  // Netlify runs this function on the real site. Locally it needs ZEROX_API_KEY in the environment.
  if (q.url.startsWith("/api/swap?")) {
    const a = await (await import("../netlify/functions/swap.mjs")).default(new Request("http://127.0.0.1" + q.url, { method: q.method }));
    return r.writeHead(a.status, Object.fromEntries(a.headers)).end(await a.text());
  }
  if (q.url === "/api/launch") {
    const a = await (await import("../netlify/functions/launch.mjs")).default(null, { geo: { country: { code: process.env.COUNTRY } } });
    return r.writeHead(a.status, Object.fromEntries(a.headers)).end(await a.text());
  }
  if (q.url === "/api/stats") {
    const a = await (await import("../netlify/functions/stats.mjs")).default(new Request("http://127.0.0.1" + q.url));
    return r.writeHead(a.status, { "content-type": a.headers.get("content-type") }).end(await a.text());
  }
  if (q.url.startsWith("/api/tokens?")) {
    const a = await (await import("../netlify/functions/tokens.mjs")).default(new Request("http://127.0.0.1" + q.url));
    return r.writeHead(a.status, { "content-type": a.headers.get("content-type") }).end(await a.text());
  }
  if (q.url.startsWith("/api/pools?")) {
    const a = await (await import("../netlify/functions/pools.mjs")).default(new Request("http://127.0.0.1" + q.url));
    return r.writeHead(a.status, { "content-type": a.headers.get("content-type") }).end(await a.text());
  }
  if (q.url === "/mcp") {
    const body = []; for await (const x of q) body.push(x);
    const a = await (await import("../netlify/functions/mcp.mjs")).default(new Request("http://" + q.headers.host + q.url, { method: q.method, headers: q.headers, ...(q.method === "POST" && { body: Buffer.concat(body) }) }));
    return r.writeHead(a.status, Object.fromEntries(a.headers)).end(await a.text());
  }
  if (/^\/swap\/./.test(q.url)) q.url = "/swap/";   // as in site/_redirects
  const f = path.join(root, path.normalize(decodeURIComponent(q.url.split("?")[0])).replace(/\/$/, "/index.html"));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
  r.writeHead(200, { ...headers, "content-type": (types[path.extname(f)] || "text/plain") + "; charset=utf-8", "cache-control": "no-store" });
  fs.createReadStream(f).pipe(r);
}).listen(port, "127.0.0.1", () => console.log("Open http://127.0.0.1:" + port));
