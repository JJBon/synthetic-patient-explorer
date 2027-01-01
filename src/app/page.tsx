"use client";

import Link from "next/link";
import { WithData } from "@/components/DataProvider";
import { PatientCard } from "@/components/PatientCard";
import { ProviderChip } from "@/components/ui";

export default function Home() {
  return (
    <WithData>
      {({ data, applied, providerBySlug }) => {
        const open = data.queue.length - applied.answered.size;
        return (
          <div className="space-y-6">
            <section className="space-y-2">
              <h1 className="text-2xl font-semibold">One patient, four providers</h1>
              <p>
                Four fictional providers each hold part of one synthetic patient&apos;s record. Concilium reconciled them into one
                record, with the lineage of every value. Where no rule settles a difference, you decide.
              </p>
              <p className="text-sm">
                {open > 0 ? (
                  <>
                    <strong>{open}</strong> of {data.queue.length} questions are waiting for you:{" "}
                    <Link href="/questions">Your questions</Link>.
                  </>
                ) : (
                  <>You have answered all {data.queue.length} questions.</>
                )}{" "}
                {applied.encounters.length} visits and {applied.results.length} results are on the{" "}
                <Link href="/timeline">timeline</Link>.
              </p>
            </section>

            {applied.patients.map((p) => (
              <PatientCard key={p.entity_id} patient={p} sources={data.sources.patient} providers={providerBySlug} />
            ))}

            <section aria-labelledby="providers-heading" className="rounded-lg border border-line p-4">
              <h2 id="providers-heading" className="text-xl font-semibold">
                The providers
              </h2>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {data.providers.map((p) => (
                  <li key={p.slug} className="rounded border border-line p-3 text-sm">
                    <ProviderChip slug={p.slug} providers={providerBySlug} />
                    <p className="mt-1 text-muted">{p.kind}</p>
                    <p className="mt-1">
                      {Object.entries(p.records)
                        .map(([t, n]) => `${n} ${t} record${n === 1 ? "" : "s"}`)
                        .join(", ")}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">
                Reconciled with {data.manifest.concilium.package} {data.manifest.concilium.version}, generated{" "}
                {data.manifest.generated_at}.
              </p>
            </section>
          </div>
        );
      }}
    </WithData>
  );
}
