// The banner, navigation and footer shown on every page.

import { NavLinks } from "./NavLinks";

export const REPO_URL = "https://github.com/JJBon/synthetic-patient-explorer";
export const CONCILIUM_URL = "https://github.com/JJBon/concilium";

export function Banner() {
  return (
    <div role="note" aria-label="About this data" className="border-b border-warn-line bg-warn-bg px-4 py-2 text-center text-sm text-warn-fg">
      <strong>Synthetic data.</strong> The patient is synthetic and the four providers are fictional.{" "}
      <strong>Not medical advice.</strong>
    </div>
  );
}

export function Nav() {
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
        <p className="text-lg font-semibold">Synthetic Patient Explorer</p>
        <NavLinks />
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-8 border-t border-line px-4 py-6 text-xs text-muted">
      <div className="mx-auto max-w-4xl space-y-2">
        <p>
          The patient record is derived from the{" "}
          <a href="https://registry.opendata.aws/synthea-coherent-data/">Synthea Coherent Data Set</a>, Copyright 2021 The MITRE
          Corporation, under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. It was split across four fictional
          providers and changed as listed in <a href={`${REPO_URL}/blob/main/ATTRIBUTION.md`}>ATTRIBUTION.md</a>.
        </p>
        <p>
          Reconciled ahead of time by <a href={CONCILIUM_URL}>Concilium</a> (Apache-2.0), an open-source record reconciliation engine.
          Source code: <a href={REPO_URL}>GitHub</a>. Synthetic data, not medical advice.
        </p>
      </div>
    </footer>
  );
}
