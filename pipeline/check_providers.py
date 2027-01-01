#!/usr/bin/env python3
"""Check the four providers' bundles before they are published. Prints counts only.

    python3 -I pipeline/check_providers.py [--deny-list real-listings.json]

- every bundle parses, is a FHIR ``collection`` Bundle tagged as test data, and its resource
  ids are unique per type;
- every phone number is fictional: NANP area code 555 (not assigned), or 555-0100 to 0199;
- every web address and e-mail domain is reserved (``example.org``, ``.example``, ``.test``,
  ``.invalid``), apart from the standard code-system and identifier-system URLs;
- no coordinates (the source's geolocation extension) and no source organisation,
  practitioner or location references are left;
- the phone, web address and e-mail checks also run on the reconciled JSON for the app
  (``public/reconciled/*.json``), when it exists;
- with ``--deny-list``: no text from that file appears anywhere in the bundles or the
  reconciled JSON (case ignored).
  The file is any JSON whose strings are the terms to refuse, for example a list of the real
  organisations' names, streets and phones that the source data set names. It is read
  locally and never copied into this repository.

Exits non-zero if a check fails.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROVIDERS = ROOT / "data" / "providers"
RECONCILED = ROOT / "public" / "reconciled"
ALLOWED_URL_HOSTS = (
    "hl7.org",
    "terminology.hl7.org",
    "loinc.org",
    "snomed.info",
    "unitsofmeasure.org",
    "www.nlm.nih.gov",
    # the attribution's licence, citation and source
    "creativecommons.org",
    "doi.org",
    "registry.opendata.aws",
)
RESERVED = re.compile(r"(^|\.)(example\.org|example\.com|example\.net|example|test|invalid|localhost)$")
# a phone number on its own: not part of a longer run of letters and digits (ids, hashes)
PHONE = re.compile(r"(?<![\w.-])(?:\+?1[\s.-]?)?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})(?![\w-])")


def strings(x):
    if isinstance(x, str):
        yield x
    elif isinstance(x, dict):
        for v in x.values():
            yield from strings(v)
    elif isinstance(x, list):
        for v in x:
            yield from strings(v)


def fictional_phone(npa: str, nxx: str, line: str) -> bool:
    return npa == "555" or (nxx == "555" and 100 <= int(line) <= 199)


def scan_text(name: str, doc, deny: list[str], counts: Counter, failures: Counter) -> None:
    """Phones, web addresses, e-mails and deny-list terms in one JSON document."""
    for s in strings(doc):
        for m in PHONE.finditer(s):
            counts["phone-like values"] += 1
            if not fictional_phone(*m.groups()):
                failures[f"{name}: phone-like value outside the fictional ranges"] += 1
        for host in re.findall(r"https?://([^/\s\"]+)", s):
            counts["web addresses"] += 1
            if not (RESERVED.search(host) or host in ALLOWED_URL_HOSTS):
                failures[f"{name}: web address outside the reserved domains"] += 1
        for dom in re.findall(r"[\w.+-]+@([\w-]+(?:\.[\w-]+)+)", s):
            counts["e-mail addresses"] += 1
            if not RESERVED.search(dom):
                failures[f"{name}: e-mail outside the reserved domains"] += 1
    low = json.dumps(doc, ensure_ascii=False).lower()
    for term in deny:
        if term in low:
            failures[f"{name}: a term from the deny list appears"] += 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", type=Path, default=PROVIDERS)
    ap.add_argument("--reconciled", type=Path, default=RECONCILED)
    ap.add_argument("--deny-list", type=Path)
    args = ap.parse_args()

    deny = []
    if args.deny_list:
        deny = sorted({s.strip().lower() for s in strings(json.loads(args.deny_list.read_text())) if len(s.strip()) >= 4})
    failures: Counter = Counter()
    counts: Counter = Counter()
    files = sorted(args.dir.glob("*.json"))
    if len(files) != 4:
        failures["expected four provider bundles"] += 1
    for f in files:
        b = json.loads(f.read_text(encoding="utf-8"))
        if b.get("resourceType") != "Bundle" or b.get("type") != "collection":
            failures[f"{f.name}: not a collection Bundle"] += 1
        if not any(t.get("code") == "HTEST" for t in b.get("meta", {}).get("tag", [])):
            failures[f"{f.name}: not tagged as test data"] += 1
        seen = set()
        for e in b.get("entry", []):
            r = e["resource"]
            counts[f"{f.stem}:{r['resourceType']}"] += 1
            key = (r["resourceType"], r["id"])
            if key in seen:
                failures[f"{f.name}: repeated resource id"] += 1
            seen.add(key)
            if r["resourceType"] == "Patient" and not any(t.get("code") == "HTEST" for t in r.get("meta", {}).get("tag", [])):
                failures[f"{f.name}: Patient not tagged as test data"] += 1
        text = json.dumps(b, ensure_ascii=False)
        if "geolocation" in text or '"latitude"' in text:
            failures[f"{f.name}: coordinates left"] += 1
        if "Organization?identifier" in text or "Practitioner?identifier" in text or "Location?identifier" in text:
            failures[f"{f.name}: source references left"] += 1
        scan_text(f.name, b, deny, counts, failures)
    for f in sorted(args.reconciled.glob("*.json")) if args.reconciled.is_dir() else []:
        counts["reconciled files"] += 1
        scan_text(f"reconciled/{f.name}", json.loads(f.read_text(encoding="utf-8")), deny, counts, failures)
    counts["deny-list terms checked"] = len(deny)
    print(json.dumps({"counts": dict(sorted(counts.items())), "failures": dict(failures)}, indent=1))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
