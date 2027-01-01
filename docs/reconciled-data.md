# The reconciled data and the person's decisions

`reconcile/reconcile.py` writes the files below to `public/reconciled/`, so the app serves them
as static files (`/reconciled/manifest.json` and so on). They are generated: do not edit them;
change the providers or the entity definitions and run `make reconcile`. The same inputs give
the same bytes. TypeScript types for them are in `src/lib/reconciled.ts`.

Synthetic data, not medical advice.

## Files

| File | Top-level key | What |
|---|---|---|
| `manifest.json` | (object) | Concilium's version, the generated time, counts, the inputs' and outputs' sha256, the attribution |
| `providers.json` | `providers` | the four fictional providers: name, kind, contact, record id formats, formatting style, record counts |
| `patient.json` | `patients` | the golden patient (one entity) |
| `encounters.json` | `encounters` | the golden visits, in date order |
| `results.json` | `results` | the golden results, in time order |
| `queue.json` | `items`, `decisions_format` | the open questions for a person |
| `sources.json` | `patient`, `encounter`, `result` | every source record as Concilium read it, by record id |
| `lineage/<type>.ttl` | | Concilium's PROV-O lineage export (RDF Turtle), checked against Concilium's SHACL shapes |

## Entities (`patients`, `encounters`, `results`)

Every entity has:

- `entity_id`: Concilium's stable entity id (`ent-` and 16 hex digits). It stays the same when
  the data is regenerated; after a merge the surviving id is kept.
- `records`: the source record ids that make up the entity (look them up in `sources.json`).
- `values`: one entry per attribute that at least one record gives (an attribute no provider
  gives is absent):
  - `value`: the golden value (the text as one source wrote it), or `null` while in conflict;
  - `status`: `settled` (by a rule or because the sources agree), `conflict` (open question),
    or `decided` (a person's answer holds);
  - `rule`: the survivorship rule that chose it (`agreement`, `most_sources`,
    `source_precedence`), or `null` for a conflict or a decision;
  - `records`: the lineage, the record ids whose claim is the golden value;
  - `conflict_id`: present when there is or was a conflict (the queue item's `item_id`);
  - `claims`: while in conflict, the record ids that disagree;
  - `decision_id`: present when a person's decision holds.

Links (resolved by Concilium's references, so they follow merges):

- each encounter has `patient`: the patient entity ids its records refer to (one);
- each result has `encounter` and `patient`: the entity ids its records refer to (one each).

Attributes per type (from `reconcile/entities/*.entity.toml`):

- patient: `name`, `birth_date`, `gender`, `marital_status` (trust-weighted majority),
  `address_line`, `city`, `state`, `postal_code`, `phone` (no rule: a person decides when the
  providers disagree). The social security number is the match key, not an attribute.
- encounter: `start`, `end`, `class`, `type_code`, `type_display`, `reason_code`,
  `reason_display`, `status`, `facility`, `clinician`.
- result: `code`, `code_display`, `category`, `effective`, `value`, `value_kind`
  (`quantity`, `coded` or `components`), `value_display`, `unit`, `status`. For `components`
  the value is a JSON array of `{code, display, value, unit}` as the source gave them.

## The queue (`queue.json`)

Each item in `items`:

- `entity_type`: `patient`, `encounter` or `result`;
- `kind`: `conflict` (the providers disagree on a value) or `candidate` (two records may be
  the same thing: a possible duplicate);
- `item_id`: Concilium's id for the question;
- `question`: **the exact text to show the person**; a decision must quote it;
- `options`: Concilium's options, `{value, label}`; for a conflict also `claimed_by`
  (`{source, record_id}`), for a candidate the values are `same` and `different`;
- for a conflict: `entity_id`, `attribute`, `claims` (`{record_id, source, value}`) and
  `option_groups`: the options grouped by Concilium's normal form of the attribute
  (`{normal_form, texts, claimed_by}`): texts in one group are the same value written
  differently, so the app can offer one choice per group;
- for a candidate: `rule` (the candidate rule that raised it), `records` (the two record ids)
  and `entities` (their two entity ids); `group_id` when Concilium grouped several pairs;
- `earlier_decisions`, when a question reopened after the data changed.

## A person's decision

The person in the app is the steward. The app keeps their answers in the browser (a reset
forgets them) and shows their effect; each answer is a Concilium decision, in this shape:

```json
{
  "format": "synthetic-patient-explorer/decisions@1",
  "decisions": [
    {
      "entity_type": "patient",
      "item_id": "<queue item_id>",
      "kind": "conflict",
      "choice": "<for a conflict: any text in one of option_groups[].texts; for a candidate: same | different>",
      "question": "<the queue item's question, exactly as shown>",
      "decided_by": "<the person, e.g. visitor>",
      "decided_at": "2027-01-07T12:00:00Z"
    }
  ]
}
```

Each decision maps to one call of Concilium's person guard:

- a conflict: `Engine.resolve(item_id, value=choice, decided_by=Person(decided_by), question=question)`;
- a candidate: `Engine.resolve(item_id, same=(choice == "same"), decided_by=..., question=...)`.

Decisions apply in order. The question quoted must be the one Concilium asks now for that
item; if the data changed since, the decision is refused, as Concilium would reopen it.

To see the effect of a set of decisions with Concilium itself:

```sh
reconcile/.venv/bin/python -I reconcile/reconcile.py --decisions decisions.json --out /tmp/decided
```

What a decision changes, so the app can show it without running Concilium:

- a conflict: the attribute's `status` becomes `decided`, its `value` the chosen text (the
  group's text as the app shows it), its lineage the records of the chosen group; nothing else
  changes;
- a candidate answered `same`: the two entities become one; Concilium keeps the older entity id
  (the other becomes an alias). The values are chosen by the survivorship rules over both
  entities' records (for visits, `source_precedence`: the copy with the full time wins);
  results and other links that pointed at either entity point at the one that remains;
- a candidate answered `different`: nothing visible changes, the question closes, and the two
  can never be merged by a rule (a cannot-link constraint).
