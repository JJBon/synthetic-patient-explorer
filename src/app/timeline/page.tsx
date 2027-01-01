"use client";

import { useMemo, useState } from "react";
import { WithData, type AppData } from "@/components/DataProvider";
import { TimelineEntry } from "@/components/TimelineEntry";
import { buildTimeline, filterTimeline, page, type ItemType } from "@/lib/timeline";

const PAGE_SIZE = 50;

function Timeline({ data, applied, providerBySlug }: AppData) {
  const [providers, setProviders] = useState<string[]>([]);
  const [types, setTypes] = useState<ItemType[]>([]);
  const [oldestFirst, setOldestFirst] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  const all = useMemo(
    () => buildTimeline(applied.encounters, applied.results, data.sources),
    [applied.encounters, applied.results, data.sources],
  );
  const filtered = useMemo(() => {
    const f = filterTimeline(all, { providers, types });
    return oldestFirst ? [...f].reverse() : f;
  }, [all, providers, types, oldestFirst]);
  const { slice, pages, index } = page(filtered, pageIndex, PAGE_SIZE);

  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

  const pager = (where: string) => (
    <nav aria-label={`Pages (${where})`} className="flex items-center justify-between gap-2 text-sm">
      <button
        type="button"
        className="rounded border border-line px-3 py-2 disabled:opacity-50"
        onClick={() => setPageIndex(index - 1)}
        disabled={index === 0}
      >
        Previous
      </button>
      <span>
        Page {index + 1} of {pages}
      </span>
      <button
        type="button"
        className="rounded border border-line px-3 py-2 disabled:opacity-50"
        onClick={() => setPageIndex(index + 1)}
        disabled={index >= pages - 1}
      >
        Next
      </button>
    </nav>
  );

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Timeline</h1>
      <p className="text-sm text-muted">
        Visits and results as the providers give them, with no interpretation. Each item lists the providers that hold it and why
        it is one item.
      </p>

      <form className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-[1fr_auto_auto]" onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend className="text-sm font-medium">Providers</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {data.providers.map((p) => (
              <label key={p.slug} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={providers.includes(p.slug)}
                  onChange={() => {
                    setProviders(toggle(providers, p.slug));
                    setPageIndex(0);
                  }}
                />
                {p.name}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium">Type</legend>
          <div className="mt-1 flex gap-4">
            {(["visit", "result"] as const).map((t) => (
              <label key={t} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={types.includes(t)}
                  onChange={() => {
                    setTypes(toggle(types, t));
                    setPageIndex(0);
                  }}
                />
                {t === "visit" ? "Visits" : "Results"}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="order" className="block text-sm font-medium">
            Order
          </label>
          <select
            id="order"
            className="mt-1 rounded border border-line bg-background px-2 py-1 text-sm"
            value={oldestFirst ? "oldest" : "newest"}
            onChange={(e) => {
              setOldestFirst(e.target.value === "oldest");
              setPageIndex(0);
            }}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </div>
        <p className="text-xs text-muted sm:col-span-3">No box ticked means all.</p>
      </form>

      <p role="status" aria-live="polite" className="text-sm">
        {filtered.length} of {all.length} items
      </p>

      {pages > 1 && pager("top")}
      <ol className="space-y-3">
        {slice.map((item) => (
          <li key={item.key}>
            <TimelineEntry
              item={item}
              sources={item.type === "visit" ? data.sources.encounter : data.sources.result}
              providers={providerBySlug}
            />
          </li>
        ))}
      </ol>
      {pages > 1 && pager("bottom")}
    </div>
  );
}

export default function TimelinePage() {
  return <WithData>{(d) => <Timeline {...d} />}</WithData>;
}
