"use client";

import { WithData, type AppData } from "@/components/DataProvider";
import { CandidateQuestion, ConflictQuestion } from "@/components/Questions";
import { DECISIONS_FORMAT, validDecisions } from "@/lib/apply";
import { exportDecisions, resetDecisions } from "@/lib/decisions-store";

function Queue({ data, applied, decisions, providerBySlug }: AppData) {
  const open = data.queue.length - applied.answered.size;
  const valid = validDecisions(data.queue, decisions.decisions).kept;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Your questions</h1>
      <p className="text-sm">
        Concilium settles what its rules can. These {data.queue.length} questions it leaves to a person: you. Your answers stay in
        this browser; the patient card and the timeline show their effect.
      </p>
      <p role="status" aria-live="polite" className="text-sm font-medium">
        {open === 0 ? "All questions answered." : `${open} of ${data.queue.length} open.`}
      </p>
      {applied.dropped > 0 && (
        <p role="alert" className="rounded border border-warn-line bg-warn-bg p-2 text-sm text-warn-fg">
          {applied.dropped} stored answer{applied.dropped === 1 ? "" : "s"} no longer match the current questions and{" "}
          {applied.dropped === 1 ? "is" : "are"} ignored.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded border border-line px-3 py-2 text-sm disabled:opacity-50"
          disabled={valid.length === 0}
          onClick={() => exportDecisions({ format: DECISIONS_FORMAT, decisions: valid })}
        >
          Export my decisions
        </button>
        <button
          type="button"
          className="rounded border border-line px-3 py-2 text-sm disabled:opacity-50"
          disabled={decisions.decisions.length === 0}
          onClick={() => {
            if (window.confirm("Forget all your answers and go back to the data as Concilium reconciled it?")) resetDecisions();
          }}
        >
          Reset
        </button>
      </div>
      <p className="text-xs text-muted">
        The export is a <code>{DECISIONS_FORMAT}</code> file: <code>reconcile.py --decisions decisions.json</code> replays it with
        Concilium.
      </p>

      {data.queue.map((item) =>
        item.kind === "conflict" ? (
          <ConflictQuestion
            key={item.item_id}
            item={item}
            decision={applied.answered.get(item.item_id)}
            providers={providerBySlug}
          />
        ) : (
          <CandidateQuestion
            key={item.item_id}
            item={item}
            decision={applied.answered.get(item.item_id)}
            sources={data.sources[item.entity_type]}
            providers={providerBySlug}
          />
        ),
      )}
    </div>
  );
}

export default function QuestionsPage() {
  return <WithData>{(d) => <Queue {...d} />}</WithData>;
}
