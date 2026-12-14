// Never infer an OAuth callback or a public link from a request's Host header.
export function siteOrigin(env = process.env, production = env.NODE_ENV === "production") {
  const primary = env.NIMOROS_SITE_URL?.trim();
  const value = primary || env.FLOWMEAD_SITE_URL?.trim();
  if (!value) return undefined;

  const url = URL.parse(value);
  const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  // Older .env examples included a development URL by default.
  if (production && !primary && local) return undefined;
  if (!url || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      (production && local) || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("Set NIMOROS_SITE_URL to a public HTTPS origin without a path, or leave it blank.");
  }
  return url.origin;
}
