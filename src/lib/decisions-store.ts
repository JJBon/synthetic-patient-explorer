// The person's decisions, kept in this browser (localStorage) in the decisions@1 format.
// A reset forgets them. Synthetic data, not medical advice.

import { DECISIONS_FORMAT, emptyDecisions } from "./apply";
import type { Decision, Decisions } from "./reconciled";

export const STORAGE_KEY = "synthetic-patient-explorer:decisions";
const CHANGE_EVENT = "spe-decisions-change";

const EMPTY: Decisions = emptyDecisions();
let cachedRaw: string | null | undefined;
let cachedValue: Decisions = EMPTY;

/** Parse stored text; anything that is not a decisions@1 document counts as no decisions. */
export function parseDecisions(raw: string | null): Decisions {
  if (!raw) return EMPTY;
  try {
    const doc = JSON.parse(raw);
    if (doc?.format !== DECISIONS_FORMAT || !Array.isArray(doc.decisions)) return EMPTY;
    return { format: DECISIONS_FORMAT, decisions: doc.decisions as Decision[] };
  } catch {
    return EMPTY;
  }
}

function read(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getSnapshot(): Decisions {
  const raw = read();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedValue = parseDecisions(raw);
  }
  return cachedValue;
}

export function getServerSnapshot(): Decisions {
  return EMPTY;
}

export function subscribe(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function write(doc: Decisions | null) {
  try {
    if (doc === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
  } catch {
    // storage full or blocked: the answer is not kept
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Record an answer; it replaces an earlier answer to the same question. */
export function saveDecision(d: Decision) {
  const cur = getSnapshot().decisions.filter((x) => x.item_id !== d.item_id);
  write({ format: DECISIONS_FORMAT, decisions: [...cur, d] });
}

/** Forget the answer to one question. */
export function forgetDecision(itemId: string) {
  const cur = getSnapshot().decisions.filter((x) => x.item_id !== itemId);
  write({ format: DECISIONS_FORMAT, decisions: cur });
}

/** Forget every answer: back to the data as Concilium reconciled it. */
export function resetDecisions() {
  write(null);
}

/** The decisions as a file, for `reconcile.py --decisions`. */
export function exportDecisions(doc: Decisions) {
  const blob = new Blob([JSON.stringify(doc, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "decisions.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
