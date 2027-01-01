import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { applyDecisions, makeDecision, withoutSsn } from "@/lib/apply";
import { loadFrom, RECONCILED_DIR } from "@/lib/test-data";
import { PatientCard } from "./PatientCard";

const raw = loadFrom(RECONCILED_DIR);
const data = withoutSsn(raw);
const providers = new Map(data.providers.map((p) => [p.slug, p]));
const ssns = Object.values(raw.sources.patient)
  .map((r) => r.ssn)
  .filter((s): s is string => Boolean(s));

const render = (decisions = applyDecisions(data, [])) =>
  renderToStaticMarkup(<PatientCard patient={decisions.patients[0]} sources={data.sources.patient} providers={providers} />);

describe("PatientCard", () => {
  it("never shows the social security number", () => {
    const html = render();
    expect(ssns.length > 0).toBe(true);
    const digits = html.replace(/\D/g, "");
    expect(ssns.some((s) => html.includes(s) || digits.includes(s.replace(/\D/g, "")))).toBe(false);
    expect(/social security|ssn/i.test(html)).toBe(false);
  });

  it("shows each value's status and sources", () => {
    const html = render();
    expect(html.includes("Providers disagree")).toBe(true);
    expect(html.includes("Settled")).toBe(true);
    expect(html.includes("From: ")).toBe(true);
    expect(html.includes("Rule: ")).toBe(true);
  });

  it("shows a decided value as decided", () => {
    const item = data.queue.find((q) => q.kind === "conflict")!;
    const html = render(applyDecisions(data, [makeDecision(item, item.option_groups![0].texts[0], new Date())]));
    expect(html.includes("Decided by you")).toBe(true);
  });
});
