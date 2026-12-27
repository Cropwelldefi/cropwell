// The only place to change the name and ticker. Run npm run build afterwards.
(function (root) {
  const BRAND = { name: "Cropwell", ticker: "CWELL" };
  if (typeof module !== "undefined") module.exports = BRAND; else root.BRAND = BRAND;
})(typeof window === "undefined" ? globalThis : window);
