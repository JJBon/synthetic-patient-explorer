// The reconciled patient: each value with its status and its sources. The social security
// number is never shown (it is the match key, not an attribute, and the loader removes it).

import Link from "next/link";
import type { ShownPatient } from "@/lib/apply";
import type { PatientAttribute, Provider, SourceRecord } from "@/lib/reconciled";
import { Lineage, StatusBadge } from "./ui";

export const PATIENT_LABELS: Record<PatientAttribute, string> = {
  name: "Name",
  birth_date: "Birth date",
  gender: "Gender",
  marital_status: "Marital status",
  address_line: "Street address",
  city: "Town",
  state: "State",
  postal_code: "Postal code",
  phone: "Phone",
};

const ORDER = Object.keys(PATIENT_LABELS) as PatientAttribute[];

export function PatientCard({
  patient,
  sources,
  providers,
}: {
  patient: ShownPatient;
  sources: Record<string, SourceRecord>;
  providers: Map<string, Provider>;
}) {
  return (
    <section aria-labelledby="patient-heading" className="rounded-lg border border-line p-4">
      <h2 id="patient-heading" className="text-xl font-semibold">
        The patient, reconciled
      </h2>
      <p className="mt-1 text-sm text-muted">
        One synthetic patient from {patient.records.length} provider records. Each value shows where it comes from.
      </p>
      <dl className="mt-4 divide-y divide-line">
        {ORDER.filter((a) => patient.values[a]).map((a) => {
          const v = patient.values[a]!;
          return (
            <div key={a} className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr]">
              <dt className="text-sm font-medium">{PATIENT_LABELS[a]}</dt>
              <dd className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {v.status === "conflict" ? (
                    <span className="text-sm italic">
                      {(v.claims ?? []).length} providers disagree: <Link href="/questions">answer the question</Link>
                    </span>
                  ) : (
                    <span className="break-words">{v.value}</span>
                  )}
                  <StatusBadge status={v.status} />
                </div>
                <Lineage value={v} sources={sources} providers={providers} />
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
