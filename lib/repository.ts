import { validateRepository } from "./evaluation";
import { safeSourcePath } from "./analysis/source";

export function parseRepositoryScope(value: string) {
  const scope = value.trim().replace(/\/$/, "");
  if (value.trim().startsWith("/") || (scope && (scope.length > 240 || !safeSourcePath(scope)))) {
    throw new Error("Enter a relative skill directory within the repository.");
  }
  return scope;
}

export function parseRepositoryInput(value: string, ref: string) {
  const message = "Enter a public GitHub repository URL, such as https://github.com/owner/repository.";
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(message);
  }
  const match = /^\/([a-z\d][a-z\d-]{0,38})\/([a-z\d._-]{1,100})\/?$/i.exec(url.pathname);
  if (!match || url.protocol !== "https:" || url.hostname !== "github.com" ||
    url.username || url.password || url.port || url.search || url.hash) throw new Error(message);
  const [, owner, name] = match;
  const repository = name.replace(/\.git$/i, "");
  if (!repository || repository === "." || repository === "..") throw new Error(message);
  const canonical = `https://github.com/${owner}/${repository}`;
  const reference = ref.trim();
  const issue = validateRepository(canonical, reference || "HEAD");
  if (issue) throw new Error(issue);
  return { owner, repository, ref: reference };
}
