// Types for the JSON that reconcile/reconcile.py writes to public/reconciled/.
// See docs/reconciled-data.md. Synthetic data, not medical advice.

export type Status = "settled" | "conflict" | "decided";

export interface GoldenValue {
  value: string | null;
  status: Status;
  rule: "agreement" | "most_sources" | "source_precedence" | null;
  records: string[];
  conflict_id?: string;
  claims?: string[];
  decision_id?: string;
}

export interface Entity<A extends string> {
  entity_id: string;
  records: string[];
  values: Partial<Record<A, GoldenValue>>;
}

export type PatientAttribute =
  | "name" | "birth_date" | "gender" | "marital_status"
  | "address_line" | "city" | "state" | "postal_code" | "phone";
export type EncounterAttribute =
  | "start" | "end" | "class" | "type_code" | "type_display"
  | "reason_code" | "reason_display" | "status" | "facility" | "clinician";
export type ResultAttribute =
  | "code" | "code_display" | "category" | "effective" | "value"
  | "value_kind" | "value_display" | "unit" | "status";

export type Patient = Entity<PatientAttribute>;
export interface Encounter extends Entity<EncounterAttribute> {
  patient: string[];
}
export interface Result extends Entity<ResultAttribute> {
  encounter: string[];
  patient: string[];
}

export type EntityType = "patient" | "encounter" | "result";

export interface SourceRef {
  source: string;
  record_id: string;
}

export interface QueueItem {
  entity_type: EntityType;
  kind: "conflict" | "candidate";
  item_id: string;
  question: string;
  options: { value: string; label: string; claimed_by?: SourceRef[] }[];
  // conflicts
  entity_id?: string;
  attribute?: string;
  claims?: (SourceRef & { value: string })[];
  option_groups?: { normal_form: string | null; texts: string[]; claimed_by: SourceRef[] }[];
  earlier_decisions?: unknown[];
  // candidates
  rule?: string;
  records?: [string, string];
  entities?: [string, string];
  group_id?: string;
}

export interface Decision {
  entity_type: EntityType;
  item_id: string;
  kind: "conflict" | "candidate";
  choice: string;
  question: string;
  decided_by: string;
  decided_at: string;
}

export interface Decisions {
  format: "synthetic-patient-explorer/decisions@1";
  decisions: Decision[];
}

export interface Provider {
  slug: string;
  name: string;
  kind: string;
  town: string;
  state: string;
  street: string;
  phone: string;
  web: string;
  clinicians: string[];
  record_ids: Record<string, string>;
  style: Record<string, string>;
  exported_at: string;
  records: Partial<Record<EntityType, number>>;
}

export type SourceRecord = { source: string; observed_at: string } & Record<string, string | null>;

export interface Manifest {
  app: string;
  notice: string;
  generated_at: string;
  concilium: { package: string; version: string; view: string };
  source: Record<string, string>;
  attribution: string;
  counts: Record<EntityType, Record<string, unknown>>;
  queue: { items: number; by_kind: Record<string, number> };
  decisions_applied: number;
  rdf: Record<string, { triples: number; shacl_conforms: boolean }>;
  inputs_sha256: Record<string, string>;
  files_sha256: Record<string, string>;
}

export interface Reconciled {
  manifest: Manifest;
  providers: Provider[];
  patients: Patient[];
  encounters: Encounter[];
  results: Result[];
  queue: QueueItem[];
  sources: Record<EntityType, Record<string, SourceRecord>>;
}

/** Fetch every file from /reconciled/ (in the browser, or with a base URL on the server). */
export async function loadReconciled(base = "/reconciled"): Promise<Reconciled> {
  const get = async <T>(f: string): Promise<T> => {
    const r = await fetch(`${base}/${f}`);
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    return (await r.json()) as T;
  };
  const [manifest, p, pa, en, re, q, sources] = await Promise.all([
    get<Manifest>("manifest.json"),
    get<{ providers: Provider[] }>("providers.json"),
    get<{ patients: Patient[] }>("patient.json"),
    get<{ encounters: Encounter[] }>("encounters.json"),
    get<{ results: Result[] }>("results.json"),
    get<{ items: QueueItem[] }>("queue.json"),
    get<Reconciled["sources"]>("sources.json"),
  ]);
  return {
    manifest,
    providers: p.providers,
    patients: pa.patients,
    encounters: en.encounters,
    results: re.results,
    queue: q.items,
    sources,
  };
}
