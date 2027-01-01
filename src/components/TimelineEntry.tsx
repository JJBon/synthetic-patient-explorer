// One timeline item: a visit or a result, the providers that hold it, and why it is one item.
// Values are shown exactly as the sources give them: no flags, ranges or explanations.

import type { ShownEncounter, ShownResult, ShownValue } from "@/lib/apply";
import { parseComponents, type TimelineItem } from "@/lib/timeline";
import type { Provider, SourceRecord } from "@/lib/reconciled";
import { Lineage, ProviderChips, StatusBadge } from "./ui";

export const VISIT_LABELS: Record<string, string> = {
  start: "Start",
  end: "End",
  class: "Class",
  type_code: "Type code",
  type_display: "Type",
  reason_code: "Reason code",
  reason_display: "Reason",
  status: "Status",
  facility: "Facility",
  clinician: "Clinician",
};

export const RESULT_LABELS: Record<string, string> = {
  code: "Code",
  code_display: "Name",
  category: "Category",
  effective: "Time",
  value: "Value",
  value_kind: "Value kind",
  value_display: "Value text",
  unit: "Unit",
  status: "Status",
};

const KEY_TEXT = {
  visit: "the same start time and type",
  result: "the same code, time and value",
};

function v(e: ShownEncounter | ShownResult, a: string): string | null {
  return (e.values as Record<string, ShownValue | undefined>)[a]?.value ?? null;
}

function ResultValue({ r }: { r: ShownResult }) {
  const kind = v(r, "value_kind");
  if (kind === "components") {
    const parts = parseComponents(v(r, "value"));
    if (parts) {
      return (
        <ul className="list-inside list-disc text-sm">
          {parts.map((c, i) => (
            <li key={`${c.code ?? i}-${i}`}>
              {c.display ?? c.code}: {c.value === null || c.value === undefined ? "" : String(c.value)}
              {c.unit ? ` ${c.unit}` : ""}
            </li>
          ))}
        </ul>
      );
    }
  }
  if (kind === "coded") return <p className="text-sm">{v(r, "value_display") ?? v(r, "value")}</p>;
  return (
    <p className="text-sm">
      {v(r, "value")}
      {v(r, "unit") ? ` ${v(r, "unit")}` : ""}
    </p>
  );
}

export function TimelineEntry({
  item,
  sources,
  providers,
}: {
  item: TimelineItem;
  sources: Record<string, SourceRecord>;
  providers: Map<string, Provider>;
}) {
  const e = item.entity;
  const labels = item.type === "visit" ? VISIT_LABELS : RESULT_LABELS;
  const names = item.providers.map((p) => providers.get(p)?.name ?? p);
  const why = e.mergedBy?.length
    ? `${e.records.length} records, one item because you answered that they are the same visit.`
    : e.records.length > 1
      ? `${e.records.length} records, from ${names.join(" and ")}, one item because they have ${KEY_TEXT[item.type]}.`
      : `One record, from ${names[0] ?? "one provider"}.`;
  const title = item.type === "visit" ? (v(e, "type_display") ?? "Visit") : (v(e, "code_display") ?? "Result");

  return (
    <article className="rounded-lg border border-line p-3" aria-label={`${item.type === "visit" ? "Visit" : "Result"}: ${title}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">
          <span className="mr-2 rounded bg-surface px-1.5 py-0.5 text-xs font-normal uppercase tracking-wide text-muted">
            {item.type === "visit" ? "Visit" : "Result"}
          </span>
          {title}
        </h3>
        <time className="font-mono text-xs text-muted" dateTime={item.when ?? undefined}>
          {item.when}
        </time>
      </div>

      {item.type === "visit" ? (
        <p className="mt-1 text-sm">
          {[v(e, "class"), v(e, "reason_display"), v(e, "facility"), v(e, "clinician")].filter(Boolean).join(" · ")}
        </p>
      ) : (
        <div className="mt-1">
          <ResultValue r={e as ShownResult} />
          <p className="text-xs text-muted">{v(e, "category")}</p>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted">Held by:</span>
        <ProviderChips slugs={item.providers} providers={providers} />
        {e.mergedBy?.length ? <StatusBadge status="decided" /> : null}
      </div>
      <p className="mt-1 text-xs text-muted">{why}</p>

      <details className="mt-2 text-sm">
        <summary className="cursor-pointer select-none text-xs">Values and lineage</summary>
        <dl className="mt-2 space-y-2">
          {Object.entries(e.values as Record<string, ShownValue>).map(([a, val]) => (
            <div key={a}>
              <dt className="text-xs font-medium">
                {labels[a] ?? a} <StatusBadge status={val.status} />
              </dt>
              <dd className="break-words font-mono text-xs">{val.value}</dd>
              <dd>
                <Lineage value={val} sources={sources} providers={providers} />
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </article>
  );
}
