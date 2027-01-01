// Small shared pieces: status badges, provider chips and lineage. Synthetic data.

import type { ShownValue } from "@/lib/apply";
import type { Provider, SourceRecord, Status } from "@/lib/reconciled";

export const STATUS_LABEL: Record<Status, string> = {
  settled: "Settled",
  conflict: "Providers disagree",
  decided: "Decided by you",
};

export const RULE_LABEL: Record<string, string> = {
  agreement: "the providers agree",
  most_sources: "most providers give it",
  source_precedence: "the provider trusted first for this",
};

const STATUS_CLASS: Record<Status, string> = {
  settled: "border-line bg-surface text-fg",
  conflict: "border-warn-line bg-warn-bg text-warn-fg",
  decided: "border-info-line bg-info-bg text-info-fg",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function ProviderChip({ slug, providers }: { slug: string; providers: Map<string, Provider> }) {
  const p = providers.get(slug);
  return (
    <span className="inline-flex items-center rounded border border-line px-1.5 py-0.5 text-xs" title={p?.kind}>
      {p?.name ?? slug}
    </span>
  );
}

export function ProviderChips({ slugs, providers }: { slugs: string[]; providers: Map<string, Provider> }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {slugs.map((s) => (
        <ProviderChip key={s} slug={s} providers={providers} />
      ))}
    </span>
  );
}

/** Which records (and so which providers) a value comes from, and by which rule. */
export function Lineage({
  value,
  sources,
  providers,
}: {
  value: ShownValue;
  sources: Record<string, SourceRecord>;
  providers: Map<string, Provider>;
}) {
  const ids = value.status === "conflict" ? (value.claims ?? []) : value.records;
  const how =
    value.status === "decided"
      ? `your answer${value.decision ? ` of ${value.decision.decided_at}` : ""}`
      : value.status === "conflict"
        ? "no rule settles it: a question for you"
        : value.rule
          ? `${RULE_LABEL[value.rule] ?? value.rule}${value.merged ? ", after you merged two items" : ""}`
          : "";
  return (
    <div className="text-xs text-muted">
      <span>{value.status === "conflict" ? "Claimed by: " : "From: "}</span>
      <ul className="inline">
        {ids.map((id, i) => (
          <li key={id} className="inline">
            {providers.get(sources[id]?.source ?? "")?.name ?? sources[id]?.source ?? "unknown"}{" "}
            <code className="font-mono">{id}</code>
            {i < ids.length - 1 ? "; " : ""}
          </li>
        ))}
      </ul>
      {how && <span> · Rule: {how}</span>}
    </div>
  );
}
