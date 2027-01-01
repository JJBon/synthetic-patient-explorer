// The timeline: visits and results in time order, with the providers that hold each item.
// Values are shown exactly as the sources give them: no clinical interpretation.
// Synthetic data, not medical advice.

import type { ShownEncounter, ShownResult } from "./apply";
import type { SourceRecord } from "./reconciled";

export type ItemType = "visit" | "result";

export interface TimelineItem {
  key: string;
  type: ItemType;
  /** the time the item is sorted by, as given (start of a visit, effective time of a result) */
  when: string | null;
  sortKey: number;
  providers: string[];
  entity: ShownEncounter | ShownResult;
}

function parse(t: string | null | undefined): number {
  const n = t ? Date.parse(t) : NaN;
  return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
}

export function providersOf(records: string[], sources: Record<string, SourceRecord>): string[] {
  return [...new Set(records.map((r) => sources[r]?.source).filter((s): s is string => Boolean(s)))].sort();
}

export function buildTimeline(
  encounters: ShownEncounter[],
  results: ShownResult[],
  sources: { encounter: Record<string, SourceRecord>; result: Record<string, SourceRecord> },
): TimelineItem[] {
  const items: TimelineItem[] = [
    ...encounters.map((e) => ({
      key: `visit:${e.entity_id}`,
      type: "visit" as const,
      when: e.values.start?.value ?? null,
      sortKey: parse(e.values.start?.value),
      providers: providersOf(e.records, sources.encounter),
      entity: e,
    })),
    ...results.map((r) => ({
      key: `result:${r.entity_id}`,
      type: "result" as const,
      when: r.values.effective?.value ?? null,
      sortKey: parse(r.values.effective?.value),
      providers: providersOf(r.records, sources.result),
      entity: r,
    })),
  ];
  // newest first; a visit before its results at the same time
  return items.sort(
    (a, b) => b.sortKey - a.sortKey || (a.type === b.type ? a.key.localeCompare(b.key) : a.type === "visit" ? -1 : 1),
  );
}

export interface TimelineFilter {
  providers: string[]; // empty = all
  types: ItemType[]; // empty = all
}

export function filterTimeline(items: TimelineItem[], f: TimelineFilter): TimelineItem[] {
  return items.filter(
    (i) =>
      (f.types.length === 0 || f.types.includes(i.type)) &&
      (f.providers.length === 0 || i.providers.some((p) => f.providers.includes(p))),
  );
}

export function page<T>(items: T[], pageIndex: number, size: number): { slice: T[]; pages: number; index: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const index = Math.min(Math.max(0, pageIndex), pages - 1);
  return { slice: items.slice(index * size, index * size + size), pages, index };
}

/** A result's components, as the source gave them (value_kind "components"). */
export interface Component {
  code?: string;
  display?: string;
  value?: string | number | null;
  unit?: string | null;
}

export function parseComponents(value: string | null | undefined): Component[] | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value);
    return Array.isArray(v) ? (v as Component[]) : null;
  } catch {
    return null;
  }
}
