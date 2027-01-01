import { describe, expect, it } from "vitest";
import { applyDecisions, withoutSsn } from "./apply";
import { buildTimeline, filterTimeline, page, parseComponents } from "./timeline";
import { loadFrom, RECONCILED_DIR } from "./test-data";

const data = withoutSsn(loadFrom(RECONCILED_DIR));
const applied = applyDecisions(data, []);
const items = buildTimeline(applied.encounters, applied.results, data.sources);

describe("timeline", () => {
  it("holds every visit and result, newest first", () => {
    expect(items.length).toBe(data.encounters.length + data.results.length);
    for (let i = 1; i < items.length; i++) expect(items[i - 1].sortKey >= items[i].sortKey).toBe(true);
  });

  it("lists the providers that hold each item", () => {
    expect(items.every((i) => i.providers.length >= 1)).toBe(true);
    expect(items.some((i) => i.providers.length === 2)).toBe(true);
  });

  it("filters by type and provider", () => {
    const visits = filterTimeline(items, { providers: [], types: ["visit"] });
    expect(visits.length).toBe(data.encounters.length);
    const lab = filterTimeline(items, { providers: ["lakeside-lab"], types: [] });
    expect(lab.length > 0 && lab.every((i) => i.providers.includes("lakeside-lab"))).toBe(true);
    expect(filterTimeline(items, { providers: ["lakeside-lab"], types: ["visit"] }).length).toBe(0);
  });

  it("pages", () => {
    const p = page(items, 999, 50);
    expect(p.pages).toBe(Math.ceil(items.length / 50));
    expect(p.index).toBe(p.pages - 1);
    expect(page(items, 0, 50).slice.length).toBe(50);
  });

  it("reads components as the source gave them", () => {
    const withComponents = applied.results.filter((r) => r.values.value_kind?.value === "components");
    expect(withComponents.length > 0).toBe(true);
    expect(withComponents.every((r) => Array.isArray(parseComponents(r.values.value?.value)))).toBe(true);
    expect(parseComponents("not json")).toBeNull();
  });
});
