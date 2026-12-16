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

const inspectionUrlError = "Enter a public GitHub repository or folder URL, such as https://github.com/owner/repo/tree/main/skills/my-skill.";

function decodeTreeSegment(segment: string) {
  let value: string;
  try { value = decodeURIComponent(segment); }
  catch { throw new Error(inspectionUrlError); }
  if (!value || value !== value.trim() || /[/\\\p{Cc}]/u.test(value)) throw new Error(inspectionUrlError);
  return value;
}

// Only inspection inputs may include a tree path. Other callers require a repository identity.
export function parseInspectionSource(value: string, ref = "", directory = "") {
  const input = value.trim();
  if (input.length > 512 || /[\\?#\p{Cc}]/u.test(input)) throw new Error(inspectionUrlError);
  // Split before URL parsing so dot segments cannot silently change the selected directory.
  const match = /^(https:\/\/[^/]+\/[^/]+\/[^/]+)(?:\/tree\/(.+))?$/i.exec(input.replace(/\/$/, ""));
  if (!match) throw new Error(inspectionUrlError);
  const [treeRef, ...folders] = match[2] ? match[2].split("/").map(decodeTreeSegment) : [];
  const treeScope = folders.join("/");
  const scope = parseRepositoryScope(directory);
  if (treeRef && ref.trim() && treeRef !== ref.trim()) {
    throw new Error("The GitHub URL and the branch, tag, or commit field specify different versions.");
  }
  if (treeScope && scope && treeScope !== scope) {
    throw new Error("The GitHub URL and the skill directory field specify different folders.");
  }
  const parsed = parseRepositoryInput(match[1], treeRef || ref);
  return {
    repository: `https://github.com/${parsed.owner}/${parsed.repository}`,
    ref: parsed.ref,
    scope: treeScope ? parseRepositoryScope(treeScope) : scope,
  };
}
