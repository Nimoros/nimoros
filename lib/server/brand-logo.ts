import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { brand } from "@/lib/brand";

export async function readBrandLogo() {
  const logo = await readFile(join(process.cwd(), "public", brand.logo));
  return `data:image/png;base64,${logo.toString("base64")}`;
}
