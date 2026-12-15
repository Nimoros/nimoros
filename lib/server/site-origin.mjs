// Never infer an OAuth callback or a public link from a request's Host header.
export function siteOrigin(env = process.env, production = env.NODE_ENV === "production") {
  const primary = env.NIMOROS_SITE_URL?.trim();
  const value = primary || env.FLOWMEAD_SITE_URL?.trim();
  if (!value) return undefined;

  // A DNS name entered without a scheme always means HTTPS. Do not repair
  // arbitrary URL fragments, credentials, paths or explicitly insecure URLs.
  const bareDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\/?$/i;
  const url = URL.parse(primary && bareDomain.test(value) ? "https://" + value : value);
  const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  // Older .env examples included a development URL by default.
  if (production && !primary && local) return undefined;
  if (!url || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      (production && local) || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("Set NIMOROS_SITE_URL to a public HTTPS origin without a path, or leave it blank.");
  }
  return url.origin;
}
