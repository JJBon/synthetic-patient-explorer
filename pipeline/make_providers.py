#!/usr/bin/env python3
"""Split one synthetic patient's record across four fictional providers.

    python3 -I pipeline/make_providers.py --source coherent-11-07-2022.zip
    python3 -I pipeline/make_providers.py --source <one patient's FHIR bundle>.json

The source is one patient's FHIR R4 bundle from the Synthea Coherent Data Set (MITRE,
CC BY 4.0): either the data set's zip (the member ``fhir/*_<patient id>.json`` is read by its
exact name, nothing is extracted) or that member on its own. The source is treated as data:
it is parsed as JSON and nothing in it is run.

Writes ``data/providers/<slug>.json``: one FHIR R4 ``collection`` bundle per fictional
provider (``pipeline/providers.toml``), holding that provider's Organization, its clinicians,
its own Patient record and the encounters and results it holds, each with the provider's own
record ids and its own way of writing the patient's details.

What is carried from the source, unchanged: the patient's name entries, birth date, gender,
address (street line, town, state, postal code), phone, social security number and marital
status; each encounter's status, class, type, period and reason; each result's status,
category, code, time and value (or components). Nothing else: no organisations, clinicians,
locations, coordinates or other identifiers from the source (they are replaced by the
fictional providers), and none of the other resource types. Nothing clinical is invented,
changed or interpreted: which provider holds what is chosen on structure only (an encounter's
class and year, a result's category, positions in date order), and the formatting changes are
to the patient's demographic details and to the precision of one provider's times. The digits
Synthea appends to generated names are dropped.

Prints counts only, never record values.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tomllib
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "pipeline" / "providers.toml"
STREET_WORDS = ROOT / "reconcile" / "vocab" / "street-words.ttl"
US_STATES = ROOT / "reconcile" / "vocab" / "us-states.ttl"
OUT = ROOT / "data" / "providers"

# Patient "G" of the Coherent Data Set: living, with every data type (chosen on structure).
DEFAULT_PATIENT = "68c6bb41-0ce1-0e78-929d-cfe07f65db03"
MAX_MEMBER = 200 * 1024 * 1024  # one patient's bundle is a few MB; refuse anything huge

SS_TYPE = {"coding": [{"system": "http://terminology.hl7.org/CodeSystem/v2-0203", "code": "SS"}]}
SSN_SYSTEM = "http://hl7.org/fhir/sid/us-ssn"
TEST_DATA_TAG = {
    "system": "http://terminology.hl7.org/CodeSystem/v3-ActReason",
    "code": "HTEST",
    "display": "test health data",
}


# ---------------------------------------------------------------- reading


def load_source(source: Path, patient_id: str) -> dict:
    """The patient's bundle, from the data set's zip or from the bundle file itself."""
    if source.suffix.lower() == ".zip":
        with zipfile.ZipFile(source) as z:
            names = [
                n
                for n in z.namelist()
                if n.startswith("fhir/") and n.count("/") == 1 and n.endswith(f"_{patient_id}.json")
            ]
            if len(names) != 1:
                sys.exit(f"expected one fhir/*_{patient_id}.json in the zip, found {len(names)}")
            if z.getinfo(names[0]).file_size > MAX_MEMBER:
                sys.exit("the patient's bundle is larger than expected; refusing to read it")
            data = z.read(names[0])
    else:
        if source.stat().st_size > MAX_MEMBER:
            sys.exit("the bundle is larger than expected; refusing to read it")
        data = source.read_bytes()
    bundle = json.loads(data)
    if bundle.get("resourceType") != "Bundle":
        sys.exit("the source is not a FHIR Bundle")
    return bundle


def labels(path: Path) -> list[tuple[str, list[str]]]:
    """(preferred label, alternative labels) of each concept line in one of our vocabularies."""
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.search(r'skos:prefLabel "([^"]+)" ; skos:altLabel (.+) \.$', line)
        if m:
            out.append((m[1], re.findall(r'"([^"]+)"', m[2])))
    return out


# ---------------------------------------------------------------- formatting


class Formats:
    """How each provider writes the patient's details (formatting only)."""

    def __init__(self):
        words = labels(STREET_WORDS)
        self.abbrev = {pref: alts[0] for pref, alts in words}
        self.expand = {alt: pref for pref, alts in words for alt in alts}
        self.state_name = {code: name for code, (name, *_) in labels(US_STATES)}

    def _words(self, line: str, fn) -> str:
        # the first word is the house number; the rest may hold street words
        parts = line.split()
        return " ".join(parts[:1] + [fn(w) for w in parts[1:]])

    def street(self, line: str, style: str) -> str:
        def short(w, dot=False):
            a = self.abbrev.get(w.lower())
            return (a.capitalize() + ("." if dot else "")) if a else w

        if style == "upper_abbrev":
            return self._words(line, short).upper()
        if style == "abbrev_dot":
            return self._words(line, lambda w: short(w, dot=True))
        if style == "lower_abbrev":
            return self._words(line, short).lower()
        if style == "spelled_out":
            return self._words(
                line, lambda w: self.expand[w.lower().rstrip(".")].capitalize()
                if w.lower().rstrip(".") in self.expand else w
            )
        raise ValueError(f"unknown address style {style!r}")

    @staticmethod
    def town(city: str, style: str) -> str:
        return city.upper() if style == "upper_abbrev" else city.lower() if style == "lower_abbrev" else city

    def state(self, code: str, style: str) -> str:
        if style == "full":
            name = self.state_name.get(code.lower())
            return name.title() if name else code
        return code

    @staticmethod
    def phone(value: str, style: str) -> str:
        d = re.sub(r"\D", "", value)
        if len(d) != 10:
            return value
        a, b, c = d[:3], d[3:6], d[6:]
        return {
            "paren": f"({a}) {b}-{c}",
            "dots": f"{a}.{b}.{c}",
            "dashes": f"{a}-{b}-{c}",
            "digits": d,
        }[style]

    @staticmethod
    def ssn(value: str, style: str) -> str:
        d = re.sub(r"\D", "", value)
        return d if style == "digits" else f"{d[:3]}-{d[3:5]}-{d[5:]}"

    @staticmethod
    def name(entry: dict, style: str) -> dict:
        # Synthea appends digits to the names it generates, to mark them as generated; a
        # provider would not write them, so they are dropped
        def plain(s: str) -> str:
            return re.sub(r"\d+", "", s).strip()

        given_list = [plain(g) for g in entry.get("given", [])]
        given = " ".join(given_list)
        family = plain(entry.get("family", ""))
        if style == "structured":
            out = {"use": "official", "family": family, "given": given_list}
            if entry.get("prefix"):
                out["prefix"] = list(entry["prefix"])
            return out
        if style == "family_upper":
            return {"use": "official", "family": family.upper(), "given": given_list}
        if style == "family_comma_given_upper":
            return {"use": "official", "text": f"{family.upper()}, {given.upper()}"}
        if style == "family_comma_given":
            return {"use": "official", "text": f"{family}, {given}"}
        raise ValueError(f"unknown name style {style!r}")

    @staticmethod
    def time(value: str | None, style: str) -> str | None:
        if value is None:
            return None
        return value[:10] if style == "date_only" else value


# ---------------------------------------------------------------- the split


def split(bundle: dict, patient_id: str, cfg: dict):
    """Which provider holds which encounter and result. Structure only."""
    res = defaultdict(list)
    for e in bundle["entry"]:
        res[e["resource"]["resourceType"]].append(e["resource"])
    patients = [p for p in res["Patient"] if p["id"] == patient_id]
    if len(patients) != 1:
        sys.exit("the bundle does not hold exactly one Patient with that id")
    patient = patients[0]

    encounters = sorted(res["Encounter"], key=lambda e: (e["period"]["start"], e["id"]))
    enc_by_id = {e["id"]: e for e in encounters}
    sp = cfg["split"]
    owner = {}
    for e in encounters:
        if e["class"]["code"] in sp["hospital_classes"]:
            owner[e["id"]] = sp["hospital"]
        elif int(e["period"]["start"][:4]) < sp["primary_care_from_year"]:
            owner[e["id"]] = sp["family_practice"]
        else:
            owner[e["id"]] = sp["primary_care"]

    ov = cfg["overlaps"]
    enc_holders = {e["id"]: [owner[e["id"]]] for e in encounters}
    emergency = [e["id"] for e in encounters if e["class"]["code"] == "EMER"]
    for eid in emergency[: ov["hospital_visits_copied_to_primary_care"]]:
        enc_holders[eid].append(sp["primary_care"])
    family = [e["id"] for e in encounters if owner[e["id"]] == sp["family_practice"]]
    n = ov["family_practice_visits_copied_to_primary_care"]
    for eid in family[-n:] if n else []:
        enc_holders[eid].append(sp["primary_care"])

    def enc_of(o):
        ref = o.get("encounter", {}).get("reference", "")
        return ref.rsplit(":", 1)[-1].rsplit("/", 1)[-1]

    def is_lab(o):
        return any(
            c.get("code") == "laboratory" for cat in o.get("category", []) for c in cat.get("coding", [])
        )

    has_lab = {enc_of(o) for o in res["Observation"] if is_lab(o)}
    hospital_with_lab = [e["id"] for e in encounters if owner[e["id"]] == sp["hospital"] and e["id"] in has_lab]
    lab_also_at_hospital = set(hospital_with_lab[: ov["lab_results_of_hospital_visits_also_at_hospital"]])
    results, skipped = [], Counter()
    for o in res["Observation"]:
        if "valueSampledData" in o:
            skipped["waveform"] += 1
            continue
        if not any(k.startswith("value") for k in o) and "component" not in o:
            skipped["no value"] += 1
            continue
        eid = enc_of(o)
        if eid not in enc_by_id:
            skipped["no encounter"] += 1
            continue
        if is_lab(o):
            holders = [sp["laboratory"]]
            if eid in lab_also_at_hospital:
                holders.append(sp["hospital"])
        else:
            holders = [owner[eid]]
        results.append((o, eid, holders))
    results.sort(key=lambda t: (t[0]["effectiveDateTime"], t[0]["code"]["coding"][0]["code"], t[0]["id"]))
    return patient, encounters, owner, enc_holders, results, skipped


# ---------------------------------------------------------------- writing


def build(bundle: dict, patient_id: str, cfg: dict) -> tuple[dict[str, dict], dict]:
    fmt = Formats()
    providers = {p["slug"]: p for p in cfg["provider"]}
    patient, encounters, owner, enc_holders, results, skipped = split(bundle, patient_id, cfg)
    conflicts = cfg["conflicts"]

    # record ids, per provider, in date order
    enc_id: dict[tuple[str, str], str] = {}
    counters = Counter()
    for e in encounters:
        for slug in enc_holders[e["id"]]:
            counters[slug, "encounter"] += 1
            enc_id[slug, e["id"]] = providers[slug]["ids"]["encounter"].format(n=counters[slug, "encounter"])
    # the clinician who saw the patient: the owner's, by position in its own list
    clinician = {}
    seen = Counter()
    for e in encounters:
        p = providers[owner[e["id"]]]
        if p["clinicians"]:
            clinician[e["id"]] = p["clinicians"][seen[p["slug"]] % len(p["clinicians"])]
        seen[p["slug"]] += 1

    def org_ref(slug, here):
        p = providers[slug]
        if slug == here:
            return {"reference": f"Organization/{slug}", "display": p["name"]}
        return {"identifier": {"system": "urn:ietf:rfc:3986", "value": f"https://{p['domain']}"}, "display": p["name"]}

    out = {}
    summary = {}
    for slug, p in providers.items():
        st = p["style"]
        entries = []

        def add(resource):
            entries.append({
                "fullUrl": f"https://{p['domain']}/fhir/{resource['resourceType']}/{resource['id']}",
                "resource": resource,
            })

        add({
            "resourceType": "Organization",
            "id": slug,
            "identifier": [{"system": "urn:ietf:rfc:3986", "value": f"https://{p['domain']}"}],
            "active": True,
            "name": p["name"],
            "telecom": [{"system": "phone", "value": p["phone"]}, {"system": "url", "value": f"https://{p['domain']}"}],
            "address": [{"line": [p["street"]], "city": p["town"], "state": p["state"], "country": "US"}],
        })
        for i, name in enumerate(p["clinicians"]):
            add({"resourceType": "Practitioner", "id": f"{slug}-pr-{i + 1}", "name": [{"text": name}]})

        # the patient, in this provider's own way
        entry = next((n for n in patient["name"] if n.get("use") == st["name_use"]), patient["name"][0])
        src_addr = patient["address"][0]
        line = conflicts["other_address_line"] if slug in conflicts["other_address_at"] else src_addr["line"][0]
        address = {
            "use": "home",
            "line": [fmt.street(line, st["address"])],
            "city": fmt.town(src_addr["city"], st["address"]),
            "state": fmt.state(src_addr["state"], st["state"]),
        }
        if src_addr.get("postalCode") and st.get("postal") != "missing":
            address["postalCode"] = src_addr["postalCode"]
        address["country"] = src_addr.get("country", "US")
        phone = next(t["value"] for t in patient["telecom"] if t.get("system") == "phone")
        if slug in conflicts["other_phone_at"]:
            phone = conflicts["other_phone"]
        identifiers = [{"system": f"https://{p['domain']}/ids/patient", "value": p["ids"]["patient"]}]
        if st["ssn"] != "missing":
            ssn = next(i["value"] for i in patient["identifier"] if i.get("system") == SSN_SYSTEM)
            identifiers.append({"type": SS_TYPE, "system": SSN_SYSTEM, "value": fmt.ssn(ssn, st["ssn"])})
        pat = {
            "resourceType": "Patient",
            "id": p["ids"]["patient"],
            "meta": {"tag": [TEST_DATA_TAG]},
            "identifier": identifiers,
            "name": [fmt.name(entry, st["name"])],
            "telecom": [{"system": "phone", "value": fmt.phone(phone, st["phone"]), "use": "home"}],
            "gender": patient["gender"],
            "birthDate": patient["birthDate"],
            "address": [address],
            "managingOrganization": {"reference": f"Organization/{slug}"},
        }
        if st["marital"] == "coded" and patient.get("maritalStatus"):
            pat["maritalStatus"] = patient["maritalStatus"]
        add(pat)

        n_enc = n_res = 0
        for e in encounters:
            if slug not in enc_holders[e["id"]]:
                continue
            here = owner[e["id"]] == slug
            rid = enc_id[slug, e["id"]]
            enc = {
                "resourceType": "Encounter",
                "id": rid,
                "identifier": [{"system": f"https://{p['domain']}/ids/encounter", "value": rid}],
                "status": e["status"],
                "class": e["class"],
                "type": e["type"],
                "subject": {"reference": f"Patient/{p['ids']['patient']}"},
                "period": {k: fmt.time(v, st["time"]) for k, v in e["period"].items()},
                "serviceProvider": org_ref(owner[e["id"]], slug),
            }
            if e["id"] in clinician:
                c = clinician[e["id"]]
                o = providers[owner[e["id"]]]
                who = {"reference": f"Practitioner/{o['slug']}-pr-{o['clinicians'].index(c) + 1}", "display": c} if here else {"display": c}
                enc["participant"] = [{"individual": who}]
            if e.get("reasonCode"):
                enc["reasonCode"] = e["reasonCode"]
            add(enc)
            n_enc += 1

        for o, eid, holders in results:
            if slug not in holders:
                continue
            n_res += 1
            rid = p["ids"]["result"].format(n=n_res)
            held_enc = enc_id.get((slug, eid))
            if held_enc:
                enc_ref = {"reference": f"Encounter/{held_enc}"}
            else:  # the laboratory: the ordering provider's encounter, by its identifier
                op = providers[owner[eid]]
                enc_ref = {
                    "identifier": {"system": f"https://{op['domain']}/ids/encounter", "value": enc_id[op["slug"], eid]},
                    "display": op["name"],
                }
            obs = {
                "resourceType": "Observation",
                "id": rid,
                "identifier": [{"system": f"https://{p['domain']}/ids/result", "value": rid}],
                "status": o["status"],
                "category": o.get("category", []),
                "code": o["code"],
                "subject": {"reference": f"Patient/{p['ids']['patient']}"},
                "encounter": enc_ref,
                "effectiveDateTime": fmt.time(o["effectiveDateTime"], st["time"]),
                "issued": fmt.time(o.get("issued"), st["time"]) if st["time"] != "date_only" else None,
                "performer": [{"reference": f"Organization/{slug}", "display": p["name"]}],
            }
            if obs["issued"] is None:
                del obs["issued"]
            for k in o:
                if k.startswith("value") or k == "component":
                    obs[k] = o[k]
            add(obs)

        out[slug] = {
            "resourceType": "Bundle",
            "id": f"{slug}-export",
            "meta": {"tag": [TEST_DATA_TAG], "lastUpdated": p["exported_at"]},
            "type": "collection",
            "timestamp": p["exported_at"],
            "entry": entries,
        }
        summary[slug] = {"encounters": n_enc, "results": n_res}

    summary["_overlaps"] = {
        "encounters_held_twice": sum(1 for h in enc_holders.values() if len(h) > 1),
        "results_held_twice": sum(1 for _, _, h in results if len(h) > 1),
    }
    summary["_source"] = {
        "encounters": len(encounters),
        "results_kept": len(results),
        "observations_left_out": dict(skipped),
    }
    return out, summary


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", required=True, type=Path, help="the Coherent zip, or one patient's FHIR bundle")
    ap.add_argument("--patient", default=DEFAULT_PATIENT, help="the Patient.id in the source")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()

    cfg = tomllib.loads(CONFIG.read_text(encoding="utf-8"))
    bundles, summary = build(load_source(args.source, args.patient), args.patient, cfg)
    args.out.mkdir(parents=True, exist_ok=True)
    for slug, b in bundles.items():
        text = json.dumps(b, indent=1, ensure_ascii=False) + "\n"
        (args.out / f"{slug}.json").write_text(text, encoding="utf-8")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
