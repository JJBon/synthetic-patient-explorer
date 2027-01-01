"use client";

// "Your questions": the steward queue. Each answer is a Concilium decision kept in this browser.

import { useId, useState } from "react";
import { makeDecision } from "@/lib/apply";
import { forgetDecision, saveDecision } from "@/lib/decisions-store";
import type { Decision, Provider, QueueItem, SourceRecord } from "@/lib/reconciled";
import { PATIENT_LABELS } from "./PatientCard";
import { VISIT_LABELS } from "./TimelineEntry";
import { ProviderChips } from "./ui";

function Answered({ item, decision, label }: { item: QueueItem; decision: Decision; label: string }) {
  return (
    <div className="rounded border border-info-line bg-info-bg p-3 text-sm text-info-fg">
      <p>
        <strong>Your answer:</strong> {label}
      </p>
      <p className="text-xs">
        Decided by {decision.decided_by} at {decision.decided_at}
      </p>
      <button
        type="button"
        className="mt-2 rounded border border-info-line px-3 py-1.5 text-sm"
        onClick={() => forgetDecision(item.item_id)}
      >
        Change answer
      </button>
    </div>
  );
}

function QuestionText({ item, id }: { item: QueueItem; id: string }) {
  return (
    <blockquote id={id} className="whitespace-pre-line border-l-4 border-line pl-3 text-sm">
      {item.question}
    </blockquote>
  );
}

export function ConflictQuestion({
  item,
  decision,
  providers,
}: {
  item: QueueItem;
  decision?: Decision;
  providers: Map<string, Provider>;
}) {
  const [choice, setChoice] = useState<string | null>(null);
  const qid = useId();
  const groups = item.option_groups ?? [];
  const attr = (item.attribute ?? "") as keyof typeof PATIENT_LABELS;
  return (
    <section aria-labelledby={`${qid}-h`} className="space-y-3 rounded-lg border border-line p-4">
      <h2 id={`${qid}-h`} className="text-lg font-semibold">
        The providers disagree: {PATIENT_LABELS[attr] ?? item.attribute}
      </h2>
      <QuestionText item={item} id={`${qid}-q`} />
      {decision ? (
        <Answered item={item} decision={decision} label={decision.choice} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) saveDecision(makeDecision(item, choice, new Date()));
          }}
        >
          <fieldset aria-describedby={`${qid}-q`}>
            <legend className="text-sm font-medium">Choose the value to keep</legend>
            <ul className="mt-2 space-y-2">
              {groups.map((g, i) => (
                <li key={i}>
                  <label className="flex cursor-pointer gap-3 rounded border border-line p-3 has-[:checked]:border-accent">
                    <input
                      type="radio"
                      name={`${qid}-choice`}
                      value={g.texts[0]}
                      checked={choice === g.texts[0]}
                      onChange={() => setChoice(g.texts[0])}
                      className="mt-1"
                    />
                    <span className="space-y-1">
                      <span className="block break-words">{g.texts[0]}</span>
                      {g.texts.length > 1 && (
                        <span className="block text-xs text-muted">
                          The same value, also written as: {g.texts.slice(1).join("; ")}
                        </span>
                      )}
                      <span className="flex flex-wrap items-center gap-1 text-xs">
                        <span className="text-muted">Given by:</span>
                        <ProviderChips slugs={[...new Set(g.claimed_by.map((c) => c.source))]} providers={providers} />
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <button
            type="submit"
            disabled={!choice}
            className="mt-3 rounded bg-accent px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
          >
            Save answer
          </button>
        </form>
      )}
    </section>
  );
}

const SIDE_FIELDS = ["start", "end", "class", "type_display", "type_code", "reason_display", "facility", "clinician", "status"];

export function CandidateQuestion({
  item,
  decision,
  sources,
  providers,
}: {
  item: QueueItem;
  decision?: Decision;
  sources: Record<string, SourceRecord>;
  providers: Map<string, Provider>;
}) {
  const [choice, setChoice] = useState<string | null>(null);
  const qid = useId();
  const recs = (item.records ?? []).map((id) => ({ id, rec: sources[id] }));
  const labelOf = (v: string) => item.options.find((o) => o.value === v)?.label ?? v;
  return (
    <section aria-labelledby={`${qid}-h`} className="space-y-3 rounded-lg border border-line p-4">
      <h2 id={`${qid}-h`} className="text-lg font-semibold">
        A possible duplicate {item.entity_type === "encounter" ? "visit" : item.entity_type}
      </h2>
      <QuestionText item={item} id={`${qid}-q`} />
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-xs sm:text-sm">
          <caption className="sr-only">The two records side by side</caption>
          <thead>
            <tr>
              <th scope="col" className="w-24 border-b border-line p-1 text-left">
                Field
              </th>
              {recs.map(({ id, rec }) => (
                <th key={id} scope="col" className="border-b border-line p-1 text-left align-top">
                  {providers.get(rec?.source ?? "")?.name ?? rec?.source}
                  <code className="block font-mono text-xs font-normal text-muted">{id}</code>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SIDE_FIELDS.map((f) => {
              const vals = recs.map(({ rec }) => rec?.[f] ?? null);
              const differs = new Set(vals).size > 1;
              return (
                <tr key={f} className={differs ? "bg-warn-bg text-warn-fg" : ""}>
                  <th scope="row" className="border-b border-line p-1 text-left align-top font-medium">
                    {VISIT_LABELS[f] ?? f}
                    {differs && <span className="block text-xs font-normal">differs</span>}
                  </th>
                  {vals.map((v, i) => (
                    <td key={i} className="break-words border-b border-line p-1 align-top font-mono">
                      {v ?? "(not given)"}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {decision ? (
        <Answered item={item} decision={decision} label={labelOf(decision.choice)} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) saveDecision(makeDecision(item, choice, new Date()));
          }}
        >
          <fieldset aria-describedby={`${qid}-q`}>
            <legend className="text-sm font-medium">Are they the same?</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {item.options.map((o) => (
                <label
                  key={o.value}
                  className="flex cursor-pointer items-center gap-2 rounded border border-line px-3 py-2 text-sm has-[:checked]:border-accent"
                >
                  <input
                    type="radio"
                    name={`${qid}-choice`}
                    value={o.value}
                    checked={choice === o.value}
                    onChange={() => setChoice(o.value)}
                  />
                  {o.label}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="submit"
            disabled={!choice}
            className="mt-3 rounded bg-accent px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
          >
            Save answer
          </button>
        </form>
      )}
    </section>
  );
}
