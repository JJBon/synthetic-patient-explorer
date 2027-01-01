// Loads the committed reconciled JSON for tests (Node only). Synthetic data.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Reconciled } from "./reconciled";

export function loadFrom(dir: string): Reconciled {
  const get = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf-8"));
  return {
    manifest: get("manifest.json"),
    providers: get("providers.json").providers,
    patients: get("patient.json").patients,
    encounters: get("encounters.json").encounters,
    results: get("results.json").results,
    queue: get("queue.json").items,
    sources: get("sources.json"),
  };
}

export const RECONCILED_DIR = join(process.cwd(), "public", "reconciled");
