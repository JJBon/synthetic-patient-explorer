"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { applyDecisions, withoutSsn, type Applied } from "@/lib/apply";
import { getServerSnapshot, getSnapshot, subscribe } from "@/lib/decisions-store";
import { loadReconciled, type Decisions, type Provider, type Reconciled } from "@/lib/reconciled";

export interface AppData {
  data: Reconciled;
  applied: Applied;
  decisions: Decisions;
  providerBySlug: Map<string, Provider>;
}

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: Reconciled };

const Ctx = createContext<AppData | null>(null);
const StatusCtx = createContext<State>({ status: "loading" });

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const decisions = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    let live = true;
    loadReconciled()
      .then((d) => live && setState({ status: "ready", data: withoutSsn(d) }))
      .catch((e: unknown) => live && setState({ status: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, []);

  const value = useMemo<AppData | null>(() => {
    if (state.status !== "ready") return null;
    return {
      data: state.data,
      applied: applyDecisions(state.data, decisions.decisions),
      decisions,
      providerBySlug: new Map(state.data.providers.map((p) => [p.slug, p])),
    };
  }, [state, decisions]);

  return (
    <StatusCtx.Provider value={state}>
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
    </StatusCtx.Provider>
  );
}

/** Renders its children with the data once it has loaded; a message until then. */
export function WithData({ children }: { children: (d: AppData) => React.ReactNode }) {
  const status = useContext(StatusCtx);
  const d = useContext(Ctx);
  if (status.status === "error") {
    return (
      <p role="alert" className="rounded border border-red-300 p-4 text-sm">
        The reconciled data could not be loaded ({status.message}).
      </p>
    );
  }
  if (!d) {
    return (
      <p role="status" aria-live="polite" className="p-4 text-sm text-muted">
        Loading the reconciled data…
      </p>
    );
  }
  return <>{children(d)}</>;
}
