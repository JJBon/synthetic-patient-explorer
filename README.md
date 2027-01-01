# Synthetic Patient Explorer

Four fictional healthcare providers each hold part of one **synthetic** patient's record, and
the parts overlap and sometimes disagree. [Concilium](https://github.com/JJBon/concilium), an
open-source record reconciliation (master data management) engine, reconciles them ahead of
time into one record with the lineage of every value. In the app you are the steward: you
answer the questions no rule settles.

**Synthetic data, not medical advice.** The patient comes from the Synthea Coherent Data Set
(CC BY 4.0, see [ATTRIBUTION.md](ATTRIBUTION.md)); the providers, clinicians, towns, streets,
phone numbers and web addresses are all invented.

A Next.js app, deployed with AWS Amplify (`amplify.jsonc`).

## The four providers

| Provider | What it holds | How it writes the patient's details |
|---|---|---|
| Birchwood Family Practice (`birchwood`) | ambulatory visits before 1990 | name as `FAMILY, GIVEN` in capitals, with the family name the source record lists as the earlier one; address in capitals with postal abbreviations; dates without a time of day; no marital status |
| Cedar Row Primary Care (`cedar-row`) | ambulatory visits from 1990 and their non-laboratory results; copies of some hospital and family-practice visits | structured name; street words spelled out; phone with dots |
| Harbourview General Hospital (`harbourview`) | emergency and inpatient visits and their non-laboratory results; its own copy of one visit's laboratory results | family name in capitals; abbreviations with a full stop |
| Lakeside Diagnostics Laboratory (`lakeside-lab`) | every laboratory result, referring to the ordering provider's visit | `Family, Given`; lower case; state written out; no postal code, no social security number |

Each provider has its own record ids. On purpose, some visits and results are held by two
providers (overlaps), and the providers disagree on the patient's street address and phone
number (conflicts). Which provider holds what is chosen on structure only (a visit's class and
year, a result's category); nothing clinical is invented, changed or interpreted. The details
are in [`pipeline/providers.toml`](pipeline/providers.toml).

The providers' records are FHIR R4 bundles in [`data/providers/`](data/providers/).

## The Concilium step

[`reconcile/`](reconcile/) has its own Python environment pinned to `concilium==0.2.0a1`
(`reconcile/requirements.txt`, with hashes) and three entity definitions
(`reconcile/entities/*.entity.toml`):

- the **patient**: matched on the social security number, or on name and birth date where a
  provider does not hold it; identity details by trust-weighted majority of the providers;
  contact details decided by a person when the providers disagree;
- the **visits**: matched on start time and type; the same type on the same day is a possible
  duplicate for a person to confirm;
- the **results**: matched on code, time and value;

linked by references that follow merges. Two SKOS vocabularies (`reconcile/vocab/`) let
Concilium read "St." and "Street", or "Massachusetts" and "MA", as the same.

`reconcile/reconcile.py` writes the JSON the app reads to [`public/reconciled/`](public/reconciled/):
the golden records with each value's status, rule and lineage, the open questions with their
exact text and options, the source records, a manifest and Concilium's RDF lineage export. The
format, and how a decision in the app maps to a Concilium decision, are in
[docs/reconciled-data.md](docs/reconciled-data.md).

## Regenerate the data

Needs Python 3.11 or later and Node.js.

```sh
# 1. The providers, from the Coherent Data Set: the ~9 GB zip from
#    https://registry.opendata.aws/synthea-coherent-data/ (read in place, nothing extracted),
#    or just its file fhir/*_68c6bb41-0ce1-0e78-929d-cfe07f65db03.json
make providers SOURCE=/path/to/coherent-11-07-2022.zip

# 2. The checks: fictional phone numbers, reserved domains, no coordinates; optionally a JSON
#    file of terms that must not appear (for example the real providers the source names)
make check DENY_LIST=/path/to/terms.json

# 3. Concilium: creates reconcile/.venv, reconciles, writes public/reconciled/, and checks
#    that the JSON loads and holds together (scripts/check-reconciled.mjs)
make reconcile
```

Each step is deterministic: the same inputs give the same files. The generated time in the
manifest is pinned (`SOURCE_DATE_EPOCH`, or the newest provider export time).

## Develop the app

```sh
npm ci
npm run dev        # http://localhost:3000
npm test           # unit and component tests (vitest)
npm run lint && npm run typecheck && npm run build
```

The app reads the JSON in `public/reconciled/` in the browser and has three screens, each with
the synthetic-data banner and the attribution footer:

- **Patient**: the reconciled demographics, each value with its status (settled, providers
  disagree, decided by you), the provider records behind it and the rule that chose it. The
  social security number is never shown.
- **Timeline**: the visits and results in time order, 50 to a page, filtered by provider and
  type. Each item lists the providers that hold it and why it is one item. Values are shown as
  the sources give them, with no interpretation.
- **Your questions**: the open questions from `queue.json`, conflicts as one choice per group
  of equal values and possible duplicates side by side. Answers are kept in the browser
  (localStorage) in the `decisions@1` format and their effect shows on the other screens
  (`src/lib/apply.ts`). **Export my decisions** downloads them for
  `reconcile.py --decisions`; **Reset** forgets them.

`src/lib/apply.test.ts` can check the app's view of a set of decisions against Concilium's own
replay of the same file (see the comment at its top).

## Licence and attribution

The patient data is derived from the Synthea Coherent Data Set, Copyright 2021 The MITRE
Corporation, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the citation and
the list of changes are in [ATTRIBUTION.md](ATTRIBUTION.md). Concilium is Apache-2.0.
