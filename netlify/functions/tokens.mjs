// The list on the #tokens page. Looking up one token by address goes through /api/swap?kind=check, which has a rate limit.
import { list, chains } from "../token-data.mjs";

export default async (request) => {
  const headers = { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store" }, id = new URL(request.url).searchParams.get("chain");
  if (request.method !== "GET") return new Response('{"error":"method"}', { status: 405, headers });
  if (!chains.includes(id)) return new Response('{"error":"input"}', { status: 400, headers });
  // One answer per network serves every visitor for five minutes, which keeps this far below the sources' limits.
  const keep = (s) => ({ ...headers, "netlify-cdn-cache-control": "public, durable, " + s, "netlify-vary": "query=chain" });
  try { return new Response(JSON.stringify(await list(id)), { headers: keep("max-age=300, stale-while-revalidate=900") }); }
  catch (e) { console.error("tokens", id, String(e?.message).slice(0, 60)); return new Response('{"error":"upstream"}', { status: 502, headers: keep("max-age=20") }); }
};
export const config = { path: "/api/tokens" };
