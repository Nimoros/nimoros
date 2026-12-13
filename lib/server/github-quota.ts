import { githubCooldown } from "./rate-limit";
import { getWorkspaceDatabase } from "./workspace-database";
import { WorkspaceError } from "./http";

export function retryTime(headers: Headers, now = Date.now()) {
  const retry = headers.get("retry-after");
  if (retry) {
    const time = /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry);
    if (Number.isFinite(time) && time > now && time <= 8.64e15) return time;
  }
  const reset = Number(headers.get("x-ratelimit-reset")) * 1000;
  return reset > now && reset <= 8.64e15 ? reset : null;
}

function limitError(until: number) {
  return new WorkspaceError(`GitHub’s API limit was reached. Retry after ${new Date(until).toISOString()}.`, 429, Math.max(1, Math.ceil((until - Date.now()) / 1000)));
}

// Observe GitHub's own reset headers. A public catalog refresh must leave
// room for interactive inspections, without blocking authenticated requests.
export function createGitHubApiClient(shared?: () => ReturnType<typeof githubCooldown> | undefined) {
  const pauseUntil = { anonymous: 0, authenticated: 0 };
  let firstRequest: Promise<void> | undefined;
  let publicWindow = { reset: 0, remaining: 0 };

  async function send(url: string | URL, options: RequestInit, directory: boolean) {
    const bucket = new Headers(options.headers).has("authorization") ? "authenticated" : "anonymous";
    const cooldown = shared?.();
    const until = Math.max(pauseUntil[bucket], await cooldown?.until(bucket) ?? 0,
      directory ? await cooldown?.until("directory") ?? 0 : 0);
    if (until > Date.now()) throw limitError(until);
    if (bucket === "anonymous" && publicWindow.reset > Date.now()) {
      if (directory && publicWindow.remaining <= 20) throw limitError(publicWindow.reset);
      // Reserve in-flight calls too. A whole collection refresh starts together.
      publicWindow.remaining--;
    }
    const response = await fetch(url, options);
    const remaining = response.headers.get("x-ratelimit-remaining");
    const blocked = response.status === 429 || (response.status === 403 &&
      (remaining === "0" || response.headers.has("retry-after")));
    const reset = retryTime(response.headers);
    if (bucket === "anonymous" && reset && remaining !== null && /^\d+$/.test(remaining)) {
      if (Number(remaining) <= 20 && cooldown) await cooldown.pause("directory", reset);
      if (reset > publicWindow.reset) publicWindow = { reset, remaining: Number(remaining) };
      else publicWindow.remaining = Math.min(publicWindow.remaining, Number(remaining));
    }
    if (blocked || remaining === "0") {
      const until = reset ?? Date.now() + 60_000;
      pauseUntil[bucket] = Math.max(pauseUntil[bucket], until);
      await cooldown?.pause(bucket, until);
      if (blocked) {
        await response.body?.cancel().catch(() => undefined);
        throw limitError(until);
      }
    }
    return response;
  }

  return async function githubApiFetch(url: string | URL, options: RequestInit, directory = false) {
    // When quota is unknown, wait for one real request before sending the rest.
    if (directory && publicWindow.reset <= Date.now()) {
      if (firstRequest) await firstRequest;
      else {
        const first = send(url, options, directory);
        firstRequest = first.then(() => {}, () => {});
        try { return await first; } finally { firstRequest = undefined; }
      }
    }
    return send(url, options, directory);
  };
}

export const githubApiFetch = createGitHubApiClient(() =>
  process.env.DATABASE_URL || process.env.FLOWMEAD_DB_PATH ? githubCooldown(getWorkspaceDatabase()) : undefined);
