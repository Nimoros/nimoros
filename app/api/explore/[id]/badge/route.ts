import { connection } from "next/server";
import { publicBadge } from "@/lib/public-projection";
import { getExplorerStore } from "@/lib/server/explorer-store";

const headers = {
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Referrer-Policy": "no-referrer",
};

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await context.params;
  if (!/^pub-[a-f0-9]{32}$/.test(id)) return new Response(null, { status: 404, headers });
  try {
    const snapshot = await getExplorerStore().snapshot(id);
    return snapshot ? new Response(publicBadge(snapshot), { headers: { ...headers, "Content-Type": "image/svg+xml; charset=utf-8" } })
      : new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
