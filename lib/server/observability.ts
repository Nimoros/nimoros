// Never forward exception messages, headers, raw URLs, query strings, bodies or user IDs.
export async function captureFailure(source: "next" | "workspace", route = "/api") {
  const event = { event: "request_error", source, route, at: new Date().toISOString() };
  console.error(JSON.stringify(event));
  const endpoint = process.env.NIMOROS_ERROR_ENDPOINT;
  if (!endpoint) return;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password) return;
    const response = await fetch(url, { method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify(event), cache:"no-store", redirect:"error", signal:AbortSignal.timeout(1500) });
    await response.body?.cancel();
  } catch { /* A failing collector must not interfere with the original response. */ }
}
