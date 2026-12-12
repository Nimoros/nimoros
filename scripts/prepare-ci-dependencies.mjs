// The static CI entry point needs jiti and TypeScript. Preserve their exact
// integrity-checked lockfile entries without installing the dashboard toolchain.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

const directory = process.argv[2];
if (!directory) throw new Error("Pass a new directory for the trusted scanner dependencies.");
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url)));
const dependencies = {};
const packages = {};
for (const name of ["jiti", "typescript"]) {
  const entry = lock.packages["node_modules/" + name];
  if (!entry || entry.dependencies || !entry.integrity.startsWith("sha512-") || !entry.resolved.startsWith("https://registry.npmjs.org/" + name + "/-/")) {
    throw new Error("Review the scanner dependency closure before installing.");
  }
  dependencies[name] = entry.version;
  packages["node_modules/" + name] = entry;
}
const manifest = { name: "nimoros-ci-runtime", version: "1.0.0", private: true, dependencies };
mkdirSync(resolve(directory), { mode: 0o700 });
writeFileSync(join(directory,"package.json"), JSON.stringify(manifest), { mode: 0o600, flag: "wx" });
writeFileSync(join(directory,"package-lock.json"), JSON.stringify({ name: manifest.name, version: manifest.version,
  lockfileVersion: 3, requires: true, packages: { "": manifest, ...packages } }), { mode: 0o600, flag: "wx" });
