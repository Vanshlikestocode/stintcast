import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";

/** JSON produced by the engine into /public; changes only on redeploy, so it is cached for the build's life. */
export async function loadPublicJson<T>(file: string): Promise<T | null> {
  "use cache";
  cacheLife("max");
  try {
    return JSON.parse(await readFile(path.join(process.cwd(), "public", file), "utf8")) as T;
  } catch {
    return null;
  }
}
