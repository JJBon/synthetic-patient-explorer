// The effect of decisions, on the committed reconciled data. Assertions compare values as
// booleans so a failure prints no record values. Synthetic data, not medical advice.
//
// To compare with Concilium itself, replay a decisions file and point the test at the output:
//   reconcile/.venv/bin/python -I reconcile/reconcile.py --decisions d.json --out /tmp/decided
//   CONCILIUM_DECISIONS=d.json CONCILIUM_OUT=/tmp/decided npm test
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyDecisions, DECISIONS_FORMAT, isValidChoice, makeDecision, validDecisions, withoutSsn } from "./apply";
import type { Decision, Entity, QueueItem } from "./reconciled";
import { loadFrom, RECONCILED_DIR } from "./test-data";

const data = withoutSsn(loadFrom(RECONCILED_DIR));
const NOW = new Date("2027-01-07T12:00:00.000Z");
const conflicts = data.queue.filter((q) => q.kind === "conflict");
const candidates = data.queue.filter((q) => q.kind === "candidate");

const answer = (item: QueueItem, choice: string): Decision => makeDecision(item, choice, NOW);

describe("the data", () => {
  it("has the expected queue", () => {
    expect(data.queue.length).toBe(5);
    expect(conflicts.length).toBe(2);
    expect(candidates.length).toBe(3);
  });

  it("has no social security number once loaded", () => {
    const raw = loadFrom(RECONCILED_DIR);
    expect(Object.values(raw.sources.patient).some((r) => "ssn" in r)).toBe(true);
    expect(Object.values(data.sources.patient).some((r) => "ssn" in r)).toBe(false);
  });
});

describe("makeDecision", () => {
  it("writes the decisions@1 fields, quoting the question", () => {
    const d = answer(conflicts[0], conflicts[0].option_groups![0].texts[0]);
    expect(Object.keys(d).sort()).toEqual(["choice", "decided_at", "decided_by", "entity_type", "item_id", "kind", "question"]);
    expect(d.question === conflicts[0].question).toBe(true);
    expect(d.decided_at).toBe("2027-01-07T12:00:00Z");
    expect(d.decided_by).toBe("visitor");
    expect(DECISIONS_FORMAT).toBe("synthetic-patient-explorer/decisions@1");
  });

  it("accepts any text of a group for a conflict and same/different for a candidate", () => {
    for (const g of conflicts[0].option_groups!) for (const t of g.texts) expect(isValidChoice(conflicts[0], t)).toBe(true);
    expect(isValidChoice(conflicts[0], "not an option")).toBe(false);
    expect(isValidChoice(candidates[0], "same")).toBe(true);
    expect(isValidChoice(candidates[0], "maybe")).toBe(false);
  });
});

describe("applyDecisions", () => {
  it("changes nothing without decisions", () => {
    const a = applyDecisions(data, []);
    expect(a.encounters.length).toBe(data.encounters.length);
    expect(a.results.length).toBe(data.results.length);
    expect(a.answered.size).toBe(0);
  });

  it("a conflict: the value becomes decided, with the chosen group's records; nothing else changes", () => {
    const item = conflicts[0];
    const group = item.option_groups![1];
    const choice = group.texts[group.texts.length - 1];
    const a = applyDecisions(data, [answer(item, choice)]);
    const p = a.patients.find((x) => x.entity_id === item.entity_id)!;
    const v = p.values[item.attribute as keyof typeof p.values]!;
    expect(v.status).toBe("decided");
    expect(v.value === choice).toBe(true);
    expect(v.rule).toBeNull();
    expect(v.records).toEqual([...new Set(group.claimed_by.map((c) => c.record_id))].sort());
    expect(v.decision?.item_id).toBe(item.item_id);
    const before = data.patients.find((x) => x.entity_id === item.entity_id)!;
    for (const k of Object.keys(before.values)) {
      if (k !== item.attribute) expect(p.values[k as keyof typeof p.values] === before.values[k as keyof typeof before.values]).toBe(true);
    }
    expect(a.encounters.length).toBe(data.encounters.length);
  });

  it("a candidate answered same: the two visits become one under the first id", () => {
    const item = candidates[0];
    const [keep, gone] = item.entities!;
    const a = applyDecisions(data, [answer(item, "same")]);
    expect(a.encounters.length).toBe(data.encounters.length - 1);
    const merged = a.encounters.find((e) => e.entity_id === keep)!;
    expect(a.encounters.some((e) => e.entity_id === gone)).toBe(false);
    expect(merged.records).toEqual([...item.records!].sort());
    expect(merged.aliases).toEqual([gone]);
    expect(a.aliasOf.get(gone)).toBe(keep);
    // the copies differ only in how precisely the time is written: precedence picks one copy
    expect(merged.values.start?.rule).toBe("source_precedence");
    expect(merged.values.start?.records.length).toBe(1);
    expect(merged.values.type_code?.rule).toBe("agreement");
    expect(merged.values.type_code?.records.length).toBe(2);
    // nothing points at the merged-away visit
    expect(a.results.some((r) => r.encounter.includes(gone))).toBe(false);
  });

  it("a candidate answered different: nothing visible changes", () => {
    const a = applyDecisions(data, [answer(candidates[0], "different")]);
    expect(a.encounters.length).toBe(data.encounters.length);
    expect(a.answered.size).toBe(1);
  });

  it("ignores an answer that quotes another question, and keeps the last answer per item", () => {
    const item = conflicts[1];
    const stale = { ...answer(item, item.option_groups![0].texts[0]), question: "an older question" };
    expect(validDecisions(data.queue, [stale]).kept.length).toBe(0);
    const first = answer(item, item.option_groups![0].texts[0]);
    const second = answer(item, item.option_groups![1].texts[0]);
    const { kept, dropped } = validDecisions(data.queue, [first, second]);
    expect(kept.length).toBe(1);
    expect(dropped).toBe(1);
    expect(kept[0] === second).toBe(true);
  });
});

// Optional: the same decisions, replayed by Concilium (see the top of this file).
const out = process.env.CONCILIUM_OUT;
const decisionsFile = process.env.CONCILIUM_DECISIONS;
describe.skipIf(!out || !decisionsFile)("agrees with Concilium", () => {
  it("gives the same entities, values, statuses, rules and lineage", () => {
    const decided = loadFrom(out!);
    const doc = JSON.parse(readFileSync(decisionsFile!, "utf-8"));
    const a = applyDecisions(data, doc.decisions);
    const shape = (e: Entity<string> & { encounter?: string[]; patient?: string[] }) =>
      JSON.stringify({
        id: e.entity_id,
        records: [...e.records].sort(),
        links: [e.encounter ?? [], e.patient ?? []],
        values: Object.fromEntries(
          Object.entries(e.values)
            .sort(([x], [y]) => x.localeCompare(y))
            .map(([k, v]) => [k, [v!.value, v!.status, v!.rule, [...v!.records].sort()]]),
        ),
      });
    const same = (xs: Entity<string>[], ys: Entity<string>[]) => {
      const m = new Map(ys.map((y) => [y.entity_id, shape(y)]));
      return xs.length === ys.length && xs.every((x) => m.get(x.entity_id) === shape(x));
    };
    expect(same(a.patients, decided.patients)).toBe(true);
    expect(same(a.encounters, decided.encounters)).toBe(true);
    expect(same(a.results, decided.results)).toBe(true);
  });
});
