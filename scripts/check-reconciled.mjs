#!/usr/bin/env node
// Load the reconciled JSON the way the app will (plain JSON.parse) and check that it holds
// together: every file's sha256 matches the manifest, every link points at an entity that
// exists, every queue item names an entity and options. Prints counts only.
//
//   node scripts/check-reconciled.mjs [public/reconciled]

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "public/reconciled";
const raw = (f) => readFileSync(join(dir, f), "utf8");
const load = (f) => JSON.parse(raw(f));
const failures = [];
const fail = (msg) => failures.push(msg);

const manifest = load("manifest.json");
for (const [file, sha] of Object.entries(manifest.files_sha256)) {
  const got = createHash("sha256").update(raw(file)).digest("hex");
  if (got !== sha) fail(`${file}: sha256 differs from the manifest`);
}

const { patients } = load("patient.json");
const { encounters } = load("encounters.json");
const { results } = load("results.json");
const { items } = load("queue.json");
const sources = load("sources.json");
const { providers } = load("providers.json");

const ids = {
  patient: new Set(patients.map((p) => p.entity_id)),
  encounter: new Set(encounters.map((e) => e.entity_id)),
  result: new Set(results.map((r) => r.entity_id)),
};
const slugs = new Set(providers.map((p) => p.slug));

function checkEntities(type, list) {
  for (const ent of list) {
    for (const r of ent.records) {
      const src = sources[type][r];
      if (!src) fail(`${type} ${ent.entity_id}: record not in sources.json`);
      else if (!slugs.has(src.source)) fail(`${type} record: unknown provider`);
    }
    for (const v of Object.values(ent.values)) {
      if (!["settled", "conflict", "decided"].includes(v.status)) fail(`${type}: unknown status`);
      for (const r of v.records) if (!ent.records.includes(r)) fail(`${type}: lineage names another entity's record`);
    }
  }
}
checkEntities("patient", patients);
checkEntities("encounter", encounters);
checkEntities("result", results);

for (const e of encounters)
  for (const p of e.patient) if (!ids.patient.has(p)) fail("encounter links to an unknown patient");
for (const r of results) {
  for (const p of r.patient) if (!ids.patient.has(p)) fail("result links to an unknown patient");
  for (const e of r.encounter) if (!ids.encounter.has(e)) fail("result links to an unknown encounter");
}
for (const it of items) {
  if (!it.question || !it.options?.length) fail(`queue ${it.item_id}: no question or options`);
  if (it.kind === "conflict" && !ids[it.entity_type].has(it.entity_id)) fail("conflict on an unknown entity");
  if (it.kind === "candidate")
    for (const r of it.records) if (!sources[it.entity_type][r]) fail("candidate names an unknown record");
}

const summary = {
  concilium: manifest.concilium.version,
  generated_at: manifest.generated_at,
  patients: patients.length,
  encounters: encounters.length,
  results: results.length,
  queue_items: items.length,
  providers: providers.length,
  failures: failures.length,
};
console.log(JSON.stringify(summary, null, 1));
if (failures.length) {
  for (const f of [...new Set(failures)]) console.error(`FAIL ${f}`);
  process.exit(1);
}
