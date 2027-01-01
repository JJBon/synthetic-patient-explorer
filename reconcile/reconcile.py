#!/usr/bin/env python3
"""Reconcile the four fictional providers' records with Concilium and write JSON for the app.

    reconcile/.venv/bin/python -I reconcile/reconcile.py                 # -> public/reconciled/
    reconcile/.venv/bin/python -I reconcile/reconcile.py --decisions d.json --out /tmp/x

Reads ``data/providers/*.json`` (FHIR R4 bundles, one per provider), flattens each provider's
Patient, Encounter and Observation resources into records, and loads them into one Concilium
store with three entity types (``reconcile/entities/*.entity.toml``): the patient, the visits
and the results, linked by references. Then it writes, to ``--out``:

    manifest.json    Concilium's version, counts, the generated time, the inputs' sha256
    providers.json   the four providers and what each holds
    patient.json     the golden patient: each value with its status, rule and records
    encounters.json  the golden visits, in date order, linked to the patient
    results.json     the golden results, linked to their visit and the patient
    queue.json       the open questions for a person (conflicts, possible duplicates), with
                     the exact question text and the options
    sources.json     every source record as Concilium read it, for the lineage views
    lineage/*.ttl    Concilium's PROV-O lineage export, checked against its SHACL shapes

With ``--decisions``, a person's answers (docs/decisions.md) are recorded through Concilium's
person guard after the load, and the output shows their effect.

The output is deterministic: the same inputs and decisions give the same bytes. The time used
for every operation is ``SOURCE_DATE_EPOCH`` if set, otherwise the newest provider export time.
Prints counts only.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import os
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

from concilium import DuckDBBackend, Engine, EntityType, Person
from concilium import steward
from concilium.ontology import validate

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PROVIDERS = ROOT / "data" / "providers"
CONFIG = ROOT / "pipeline" / "providers.toml"
OUT = ROOT / "public" / "reconciled"
VIEW = "current"
TYPES = ("patient", "encounter", "result")
DECISIONS_FORMAT = "synthetic-patient-explorer/decisions@1"
ATTRIBUTION = (
    "Contains data from the Synthea Coherent Data Set, Copyright 2021 The MITRE Corporation, "
    "used under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Changed: one patient, "
    "split across four fictional providers with their own record ids and formatting, a few "
    "deliberate overlaps and demographic conflicts; see ATTRIBUTION.md."
)


# ---------------------------------------------------------------- reading the providers


def _coding(cc: dict | None) -> dict:
    c = (cc or {}).get("coding") or [{}]
    return c[0]


def _ref_id(ref: dict | None) -> str | None:
    """The record id a reference names: ``Type/id``, or a logical identifier's value."""
    if not ref:
        return None
    if "reference" in ref:
        return ref["reference"].rsplit("/", 1)[-1]
    return (ref.get("identifier") or {}).get("value")


def _name(p: dict) -> str | None:
    n = (p.get("name") or [{}])[0]
    if n.get("text"):
        return n["text"]
    parts = [*n.get("given", []), n.get("family", "")]
    return " ".join(x for x in parts if x) or None


def _value(o: dict) -> tuple[str | None, str | None, str | None, str]:
    """(value, unit, display, kind) of an Observation, as text, exactly as the source gave it."""
    if "valueQuantity" in o:
        q = o["valueQuantity"]
        return json.dumps(q.get("value")), q.get("unit"), None, "quantity"
    if "valueCodeableConcept" in o:
        cc = o["valueCodeableConcept"]
        c = _coding(cc)
        return c.get("code"), None, cc.get("text") or c.get("display"), "coded"
    if "component" in o:
        comps = [
            {
                "code": _coding(c.get("code")).get("code"),
                "display": (c.get("code") or {}).get("text") or _coding(c.get("code")).get("display"),
                "value": (c.get("valueQuantity") or {}).get("value"),
                "unit": (c.get("valueQuantity") or {}).get("unit"),
            }
            for c in o["component"]
        ]
        return json.dumps(comps, separators=(",", ":"), ensure_ascii=False), None, None, "components"
    for k in o:
        if k.startswith("value"):
            return json.dumps(o[k], sort_keys=True), None, None, k[5:].lower()
    return None, None, None, "none"


def read_providers(folder: Path) -> tuple[dict[str, list[dict]], dict[str, dict]]:
    """Records per entity type, and a summary per provider. The adapter only reads fields;
    it changes no value (a missing field is an empty value)."""
    records: dict[str, list[dict]] = {t: [] for t in TYPES}
    summary: dict[str, dict] = {}
    for f in sorted(folder.glob("*.json")):
        b = json.loads(f.read_text(encoding="utf-8"))
        slug = f.stem
        at = b["timestamp"]
        counts: Counter = Counter()
        for e in b["entry"]:
            r = e["resource"]
            rt = r["resourceType"]
            if rt == "Patient":
                addr = (r.get("address") or [{}])[0]
                phone = next((t["value"] for t in r.get("telecom", []) if t.get("system") == "phone"), None)
                ssn = next((i["value"] for i in r.get("identifier", []) if i.get("system") == "http://hl7.org/fhir/sid/us-ssn"), None)
                records["patient"].append({
                    "record_id": r["id"], "source": slug, "observed_at": at,
                    "ssn": ssn, "name": _name(r), "birth_date": r.get("birthDate"),
                    "gender": r.get("gender"),
                    "marital_status": _coding(r.get("maritalStatus")).get("code"),
                    "address_line": (addr.get("line") or [None])[0], "city": addr.get("city"),
                    "state": addr.get("state"), "postal_code": addr.get("postalCode"), "phone": phone,
                })
                counts["patient"] += 1
            elif rt == "Encounter":
                t = _coding((r.get("type") or [{}])[0])
                reason = (r.get("reasonCode") or [{}])[0]
                records["encounter"].append({
                    "record_id": r["id"], "source": slug, "observed_at": at,
                    "patient_ref": _ref_id(r.get("subject")),
                    "start": r["period"].get("start"), "end": r["period"].get("end"),
                    "class": r["class"].get("code"), "type_code": t.get("code"),
                    "type_display": (r.get("type") or [{}])[0].get("text") or t.get("display"),
                    "reason_code": _coding(reason).get("code"),
                    "reason_display": _coding(reason).get("display"),
                    "status": r.get("status"),
                    "facility": (r.get("serviceProvider") or {}).get("display"),
                    "clinician": ((r.get("participant") or [{}])[0].get("individual") or {}).get("display"),
                })
                counts["encounter"] += 1
            elif rt == "Observation":
                value, unit, display, kind = _value(r)
                c = _coding(r.get("code"))
                cats = sorted({x.get("code") for cat in r.get("category", []) for x in cat.get("coding", []) if x.get("code")})
                records["result"].append({
                    "record_id": r["id"], "source": slug, "observed_at": at,
                    "patient_ref": _ref_id(r.get("subject")),
                    "encounter_ref": _ref_id(r.get("encounter")),
                    "code": c.get("code"), "code_display": (r.get("code") or {}).get("text") or c.get("display"),
                    "category": ",".join(cats) or None, "effective": r.get("effectiveDateTime"),
                    "value": value, "value_kind": kind, "value_display": display, "unit": unit,
                    "status": r.get("status"),
                })
                counts["result"] += 1
        summary[slug] = {"exported_at": at, "records": dict(counts)}
    for t in TYPES:
        records[t].sort(key=lambda r: (r["source"], r["record_id"]))
    return records, summary


# ---------------------------------------------------------------- the store


def run(records: dict[str, list[dict]], now: datetime) -> dict[str, Engine]:
    db = DuckDBBackend()  # one in-memory store for the three types, so references resolve
    engines = {}
    for t in TYPES:
        e = Engine(EntityType.from_toml(HERE / "entities" / f"{t}.entity.toml"), db)
        e.add_records(records[t], now=now)
        engines[t] = e
    return engines


def apply_decisions(engines: dict[str, Engine], path: Path) -> int:
    """Record a person's answers, each through Concilium's person guard, as the app made them.
    Each answer names the question the person was shown; it must be the question Concilium
    asks now for that item, or the answer is refused (the data changed since)."""
    doc = json.loads(path.read_text(encoding="utf-8"))
    if doc.get("format") != DECISIONS_FORMAT:
        sys.exit(f"{path}: not a {DECISIONS_FORMAT} file")
    n = 0
    for d in doc["decisions"]:
        e = engines[d["entity_type"]]
        q = steward.question_for(e, d["item_id"])
        if q.text != d["question"]:
            sys.exit(f"decision on {d['item_id']}: the question has changed since it was answered")
        when = datetime.fromisoformat(d["decided_at"].replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)
        if q.kind == "candidate":
            e.resolve(q.ref, same=d["choice"] == "same", decided_by=Person(d["decided_by"]), question=q.text, now=when)
        elif q.kind == "conflict":  # any text with the normal form of a claimed value
            e.resolve(q.ref, value=d["choice"], decided_by=Person(d["decided_by"]), question=q.text, now=when)
        else:
            steward.record(e, q, d["choice"], Person(d["decided_by"]))
        n += 1
    return n


# ---------------------------------------------------------------- the output


def golden(e: Engine) -> dict[str, dict]:
    """Every entity of one type: its records and each attribute's value, status, rule and the
    records behind it (the lineage)."""
    lineage = defaultdict(list)
    for r in e.db.query(
        f"SELECT entity_id, attribute, record_id FROM {e.t.lineage} WHERE view = '{VIEW}' "
        "ORDER BY entity_id, attribute, record_id"
    ):
        lineage[r["entity_id"], r["attribute"]].append(r["record_id"])
    out: dict[str, dict] = {}
    for r in e.view(VIEW):
        ent = out.setdefault(r["entity_id"], {"entity_id": r["entity_id"], "records": e.records_of(r["entity_id"]), "values": {}})
        v = {"value": r["value"], "status": r["status"], "rule": r["rule"], "records": lineage[r["entity_id"], r["attribute"]]}
        if r["decision_id"]:
            v["decision_id"] = r["decision_id"]
        if r["conflict_id"]:
            v["conflict_id"] = r["conflict_id"]
            if r["status"] == "conflict":  # no lineage while open: the records that disagree
                v["claims"] = [c["record_id"] for c in e.claims(r["conflict_id"])]
        ent["values"][r["attribute"]] = v
    return out


def references(e: Engine) -> dict[str, dict[str, str]]:
    """record id -> field -> the referenced entity's stable id."""
    out: dict[str, dict[str, str]] = defaultdict(dict)
    for r in e.references():
        if r.get("entity_id"):
            out[r["record_id"]][r["field"]] = r["entity_id"]
    return out


def queue(engines: dict[str, Engine]) -> list[dict]:
    items = []
    for t in TYPES:
        e = engines[t]
        for it in e.steward_queue():
            pairs = it["pairs"] if it["kind"] == "candidate_group" else [it]
            for p in pairs:
                q = steward.question_for(e, p["item_id"])
                item = {
                    "entity_type": t,
                    "kind": q.kind,
                    "item_id": p["item_id"],
                    "question": q.text,
                    "options": [{"value": o, "label": q.labels.get(o, o)} for o in q.options],
                }
                if it["kind"] == "candidate_group":
                    item["group_id"] = it["item_id"]
                if q.kind == "conflict":
                    item["entity_id"] = it["entity_id"]
                    item["attribute"] = it["attribute"]
                    item["claims"] = [{"record_id": c["record_id"], "source": c["source"], "value": c["value"]} for c in it["claims"]]
                    for o in item["options"]:
                        o["claimed_by"] = [{"source": c["source"], "record_id": c["record_id"]} for c in it["claims"] if str(c["value"]) == o["value"]]
                    # Concilium offers each distinct text as an option; texts with one normal
                    # form are one value written differently, so the app can offer one choice
                    # per group (any text of a group is a valid answer: Engine.resolve takes
                    # any text with the normal form of a claimed value)
                    groups: dict[str, dict] = {}
                    for o in item["options"]:
                        nf = e.normal_form(it["attribute"], o["value"])
                        grp = groups.setdefault(nf, {"normal_form": nf, "texts": [], "claimed_by": []})
                        grp["texts"].append(o["value"])
                        grp["claimed_by"] += o["claimed_by"]
                    item["option_groups"] = sorted(groups.values(), key=lambda x: x["normal_form"] or "")
                    if it["earlier_decisions"]:
                        item["earlier_decisions"] = json.loads(json.dumps(it["earlier_decisions"], default=str))
                else:
                    item["rule"] = p["rule"]
                    item["records"] = [p["a"], p["b"]]
                    item["entities"] = [e.entity_of(p["a"]), e.entity_of(p["b"])]
                items.append(item)
    return items


def provider_table(summary: dict[str, dict]) -> list[dict]:
    import tomllib

    cfg = tomllib.loads(CONFIG.read_text(encoding="utf-8"))
    out = []
    for p in cfg["provider"]:
        out.append({
            "slug": p["slug"], "name": p["name"], "kind": p["kind"], "town": p["town"], "state": p["state"],
            "street": p["street"], "phone": p["phone"], "web": f"https://{p['domain']}",
            "clinicians": p["clinicians"], "record_ids": p["ids"], "style": p["style"],
            "exported_at": p["exported_at"], "records": summary.get(p["slug"], {}).get("records", {}),
        })
    return out


def dump(path: Path, data) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, indent=1, ensure_ascii=False, sort_keys=True, default=str) + "\n"
    path.write_text(text, encoding="utf-8")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--providers", type=Path, default=PROVIDERS)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--decisions", type=Path, help="a person's answers to record (docs/decisions.md)")
    ap.add_argument("--no-rdf", action="store_true", help="skip the RDF lineage export and its check")
    args = ap.parse_args()

    records, summary = read_providers(args.providers)
    if "SOURCE_DATE_EPOCH" in os.environ:
        now = datetime.fromtimestamp(int(os.environ["SOURCE_DATE_EPOCH"]), timezone.utc)
    else:
        now = max(datetime.fromisoformat(s["exported_at"].replace("Z", "+00:00")) for s in summary.values())
    now_naive = now.astimezone(timezone.utc).replace(tzinfo=None)

    engines = run(records, now_naive)
    decided = apply_decisions(engines, args.decisions) if args.decisions else 0

    g = {t: golden(engines[t]) for t in TYPES}
    refs = {t: references(engines[t]) for t in TYPES}

    def linked(t: str, ent: dict, field: str) -> list[str]:
        return sorted({refs[t][r][field] for r in ent["records"] if field in refs[t].get(r, {})})

    patients = sorted(g["patient"].values(), key=lambda x: x["entity_id"])
    encounters = []
    for ent in g["encounter"].values():
        encounters.append({**ent, "patient": linked("encounter", ent, "patient_ref")})
    encounters.sort(key=lambda x: ((x["values"]["start"]["value"] or "")[:19], x["entity_id"]))
    results = []
    for ent in g["result"].values():
        results.append({**ent, "encounter": linked("result", ent, "encounter_ref"), "patient": linked("result", ent, "patient_ref")})
    results.sort(key=lambda x: ((x["values"]["effective"]["value"] or "")[:19], x["values"]["code"]["value"] or "", x["entity_id"]))
    items = queue(engines)

    sources = {t: {r["record_id"]: {k: v for k, v in r.items() if k != "record_id"} for r in records[t]} for t in TYPES}

    out = args.out
    files = {}
    files["patient.json"] = dump(out / "patient.json", {"patients": patients})
    files["encounters.json"] = dump(out / "encounters.json", {"encounters": encounters})
    files["results.json"] = dump(out / "results.json", {"results": results})
    files["queue.json"] = dump(out / "queue.json", {"items": items, "decisions_format": DECISIONS_FORMAT})
    files["sources.json"] = dump(out / "sources.json", sources)
    files["providers.json"] = dump(out / "providers.json", {"providers": provider_table(summary)})

    rdf = {}
    if not args.no_rdf:
        for t in TYPES:
            graph = engines[t].to_rdf(base="urn:synthetic-patient-explorer:")
            ok, _report = validate(graph)
            text = graph.serialize(format="turtle")
            p = out / "lineage" / f"{t}.ttl"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, encoding="utf-8")
            files[f"lineage/{t}.ttl"] = hashlib.sha256(text.encode("utf-8")).hexdigest()
            rdf[t] = {"triples": len(graph), "shacl_conforms": ok}

    counts = {}
    for t in TYPES:
        s = engines[t].stats()
        ents = g[t].values()
        counts[t] = {
            "records": len(records[t]),
            "records_by_provider": dict(sorted(Counter(r["source"] for r in records[t]).items())),
            "entities": len(g[t]),
            "entities_held_by_two_or_more_records": sum(1 for x in ents if len(x["records"]) > 1),
            "values_by_status": dict(sorted(Counter(v["status"] for x in ents for v in x["values"].values()).items())),
            "values_by_rule": dict(sorted(Counter(v["rule"] or "none" for x in ents for v in x["values"].values()).items())),
            "open_conflicts": s["open_conflicts"],
            "open_candidates": s["open_candidates"],
            "unresolved_references": s.get("unresolved_references", 0),
        }
    inputs = {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(args.providers.glob("*.json"))}
    for f in sorted((HERE / "entities").glob("*.toml")) + sorted((HERE / "vocab").glob("*.ttl")):
        inputs[str(f.relative_to(ROOT))] = hashlib.sha256(f.read_bytes()).hexdigest()
    manifest = {
        "app": "Synthetic Patient Explorer",
        "notice": "Synthetic data, not medical advice. Fictional providers.",
        "generated_at": now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "generated_at_note": "pinned for reproducibility: SOURCE_DATE_EPOCH, or the newest provider export time",
        "concilium": {"package": "concilium", "version": importlib.metadata.version("concilium"), "view": VIEW},
        "source": {
            "dataset": "Synthea Coherent Data Set", "release": "coherent-11-07-2022",
            "publisher": "The MITRE Corporation", "licence": "CC-BY-4.0",
            "licence_url": "https://creativecommons.org/licenses/by/4.0/",
            "doi": "https://doi.org/10.3390/electronics11081199",
            "patient": "68c6bb41-0ce1-0e78-929d-cfe07f65db03",
        },
        "attribution": ATTRIBUTION,
        "counts": counts,
        "queue": {
            "items": len(items),
            "by_kind": dict(sorted(Counter(f"{i['entity_type']}:{i['kind']}" for i in items).items())),
        },
        "decisions_applied": decided,
        "rdf": rdf,
        "inputs_sha256": inputs,
        "files_sha256": files,
    }
    dump(out / "manifest.json", manifest)
    print(json.dumps({"counts": counts, "queue": manifest["queue"], "decisions_applied": decided, "rdf": rdf}, indent=1))


if __name__ == "__main__":
    main()
