// The effect of a person's decisions on the reconciled data, computed in the browser as
// docs/reconciled-data.md describes, so the app can show it without running Concilium.
// `reconcile.py --decisions` replays the same decisions with Concilium itself.
// Synthetic data, not medical advice.

import type {
  Decision,
  Decisions,
  EncounterAttribute,
  Entity,
  EntityType,
  GoldenValue,
  PatientAttribute,
  QueueItem,
  Reconciled,
  ResultAttribute,
  SourceRecord,
} from "./reconciled";

export const DECISIONS_FORMAT = "synthetic-patient-explorer/decisions@1" as const;

/**
 * Source precedence per entity type, from reconcile/entities/*.entity.toml ([sources]).
 * Used when a person merges two entities and their records disagree on a value.
 */
export const PRECEDENCE: Partial<Record<EntityType, string[]>> = {
  encounter: ["harbourview", "cedar-row", "birchwood"],
  result: ["lakeside-lab", "harbourview", "cedar-row", "birchwood"],
};

/** Fields of a source record that are bookkeeping or references, not attributes. */
const NOT_ATTRIBUTES = new Set(["source", "observed_at", "patient_ref", "encounter_ref", "ssn"]);

/** A copy of the data with the social security number removed from every source record. */
export function withoutSsn(data: Reconciled): Reconciled {
  const patient: Record<string, SourceRecord> = {};
  for (const [id, rec] of Object.entries(data.sources.patient ?? {})) {
    const copy = { ...rec };
    delete copy.ssn;
    patient[id] = copy;
  }
  return { ...data, sources: { ...data.sources, patient } };
}

export function emptyDecisions(): Decisions {
  return { format: DECISIONS_FORMAT, decisions: [] };
}

/** The decision that answers a queue item, in the decisions@1 format. */
export function makeDecision(item: QueueItem, choice: string, now: Date, decidedBy = "visitor"): Decision {
  return {
    entity_type: item.entity_type,
    item_id: item.item_id,
    kind: item.kind,
    choice,
    question: item.question,
    decided_by: decidedBy,
    decided_at: now.toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
}

/** Is this a valid answer to this item? (Concilium would refuse the others.) */
export function isValidChoice(item: QueueItem, choice: string): boolean {
  if (item.kind === "candidate") return choice === "same" || choice === "different";
  return (item.option_groups ?? []).some((g) => g.texts.includes(choice));
}

/**
 * Keep only the decisions that still answer a current question: one per item (the last one),
 * quoting the question exactly, with a valid choice. Returns the kept decisions in order and
 * how many were dropped.
 */
export function validDecisions(queue: QueueItem[], decisions: Decision[]): { kept: Decision[]; dropped: number } {
  const byId = new Map(queue.map((q) => [q.item_id, q]));
  const last = new Map<string, Decision>();
  for (const d of decisions) last.set(d.item_id, d);
  const kept: Decision[] = [];
  for (const d of last.values()) {
    const q = byId.get(d.item_id);
    if (q && q.question === d.question && q.kind === d.kind && isValidChoice(q, d.choice)) kept.push(d);
  }
  return { kept, dropped: decisions.length - kept.length };
}

/** A value after the person's decisions: the golden value plus the decision that holds. */
export interface ShownValue extends GoldenValue {
  decision?: Decision;
  /** true when the value came from merging two entities by a person's decision */
  merged?: boolean;
}

export interface ShownEntity<A extends string> extends Entity<A> {
  values: Partial<Record<A, ShownValue>>;
  /** the candidate decisions that merged other entities into this one */
  mergedBy?: Decision[];
  /** entity ids merged into this one */
  aliases?: string[];
}

export type ShownPatient = ShownEntity<PatientAttribute>;
export type ShownEncounter = ShownEntity<EncounterAttribute> & { patient: string[] };
export type ShownResult = ShownEntity<ResultAttribute> & { encounter: string[]; patient: string[] };

export interface Applied {
  patients: ShownPatient[];
  encounters: ShownEncounter[];
  results: ShownResult[];
  /** item_id -> the decision that answers it */
  answered: Map<string, Decision>;
  /** merged-away entity id -> surviving entity id */
  aliasOf: Map<string, string>;
  dropped: number;
}

function sortedUnique(xs: string[]): string[] {
  return [...new Set(xs)].sort();
}

/** Survivorship over the records of a merged entity, as the entity definition sets it. */
export function survive(
  attribute: string,
  records: string[],
  sources: Record<string, SourceRecord>,
  precedence: string[] | undefined,
): GoldenValue | null {
  const claims = records
    .map((id) => ({ id, rec: sources[id] }))
    .filter((c) => c.rec && c.rec[attribute] !== null && c.rec[attribute] !== undefined);
  if (claims.length === 0) return null;
  const values = new Set(claims.map((c) => c.rec[attribute]));
  if (values.size === 1) {
    return {
      value: claims[0].rec[attribute] as string,
      status: "settled",
      rule: "agreement",
      records: sortedUnique(claims.map((c) => c.id)),
    };
  }
  const rank = (s: string) => {
    const i = (precedence ?? []).indexOf(s);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const best = [...claims].sort((a, b) => rank(a.rec.source) - rank(b.rec.source) || a.id.localeCompare(b.id))[0];
  const value = best.rec[attribute] as string;
  return {
    value,
    status: "settled",
    rule: "source_precedence",
    records: sortedUnique(claims.filter((c) => c.rec[attribute] === value && c.rec.source === best.rec.source).map((c) => c.id)),
  };
}

function mergeInto<E extends ShownEncounter | ShownResult>(
  keep: E,
  gone: E,
  sources: Record<string, SourceRecord>,
  precedence: string[] | undefined,
  decision: Decision,
): E {
  const records = sortedUnique([...keep.records, ...gone.records]);
  const attributes = new Set<string>([...Object.keys(keep.values), ...Object.keys(gone.values)]);
  for (const r of records) for (const k of Object.keys(sources[r] ?? {})) if (!NOT_ATTRIBUTES.has(k)) attributes.add(k);
  const values: Record<string, ShownValue> = {};
  for (const a of [...attributes].sort()) {
    const v = survive(a, records, sources, precedence);
    if (v) values[a] = { ...v, merged: true };
  }
  return {
    ...keep,
    records,
    values,
    mergedBy: [...(keep.mergedBy ?? []), ...(gone.mergedBy ?? []), decision],
    aliases: sortedUnique([...(keep.aliases ?? []), gone.entity_id, ...(gone.aliases ?? [])]),
  };
}

function timeOf(v: ShownValue | undefined): number {
  const t = v?.value ? Date.parse(v.value) : NaN;
  return Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
}

/** Apply the person's decisions (in order) to the reconciled data. */
export function applyDecisions(data: Reconciled, decisions: Decision[]): Applied {
  const { kept, dropped } = validDecisions(data.queue, decisions);
  const byItem = new Map(data.queue.map((q) => [q.item_id, q]));
  const answered = new Map<string, Decision>();
  const aliasOf = new Map<string, string>();

  const patients = new Map<string, ShownPatient>(data.patients.map((p) => [p.entity_id, { ...p, values: { ...p.values } }]));
  const encounters = new Map<string, ShownEncounter>(data.encounters.map((e) => [e.entity_id, { ...e, values: { ...e.values } }]));
  const results = new Map<string, ShownResult>(data.results.map((r) => [r.entity_id, { ...r, values: { ...r.values } }]));
  const tables = { patient: patients, encounter: encounters, result: results } as const;
  const resolve = (id: string) => {
    let cur = id;
    while (aliasOf.has(cur)) cur = aliasOf.get(cur)!;
    return cur;
  };

  for (const d of kept) {
    const item = byItem.get(d.item_id)!;
    answered.set(d.item_id, d);
    if (item.kind === "conflict") {
      // the attribute becomes decided: the chosen text, with the chosen group's records
      const table = tables[item.entity_type] as Map<string, ShownEntity<string>>;
      const ent = table.get(resolve(item.entity_id ?? ""));
      const attr = item.attribute ?? "";
      const group = (item.option_groups ?? []).find((g) => g.texts.includes(d.choice));
      if (!ent || !group) continue;
      const before = ent.values[attr];
      ent.values[attr] = {
        value: d.choice,
        status: "decided",
        rule: null,
        records: sortedUnique(group.claimed_by.map((c) => c.record_id)),
        conflict_id: before?.conflict_id ?? item.item_id,
        decision: d,
      };
    } else if (d.choice === "same" && item.entities && item.entity_type !== "patient") {
      // two entities become one; the older id (the first) stays, the other becomes an alias
      const [a, b] = item.entities.map(resolve);
      if (a === b) continue;
      const table = tables[item.entity_type] as Map<string, ShownEncounter | ShownResult>;
      const keep = table.get(a);
      const gone = table.get(b);
      if (!keep || !gone) continue;
      table.set(a, mergeInto(keep, gone, data.sources[item.entity_type], PRECEDENCE[item.entity_type], d));
      table.delete(b);
      aliasOf.set(b, a);
    }
    // a candidate answered "different": nothing visible changes
  }

  // links that pointed at a merged-away entity point at the one that remains
  const relink = (ids: string[]) => sortedUnique(ids.map(resolve));
  const encounterList = [...encounters.values()]
    .map((e) => (aliasOf.size ? { ...e, patient: relink(e.patient) } : e))
    .sort((x, y) => timeOf(x.values.start) - timeOf(y.values.start) || x.entity_id.localeCompare(y.entity_id));
  const resultList = [...results.values()]
    .map((r) => (aliasOf.size ? { ...r, encounter: relink(r.encounter), patient: relink(r.patient) } : r))
    .sort((x, y) => timeOf(x.values.effective) - timeOf(y.values.effective) || x.entity_id.localeCompare(y.entity_id));

  return {
    patients: [...patients.values()],
    encounters: encounterList,
    results: resultList,
    answered,
    aliasOf,
    dropped,
  };
}
