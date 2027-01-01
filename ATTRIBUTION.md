# Attribution

## The synthetic patient record

The patient record in `data/providers/` and `public/reconciled/` is derived from the
**Synthea Coherent Data Set** (release `coherent-11-07-2022`), a synthetic population made by
The MITRE Corporation with the Synthea patient generator. No real person's data is in it.

- Copyright 2021 - The MITRE Corporation. MITRE Public Release Case Number: 21-1917.
- Licence: [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
- Source: [registry.opendata.aws/synthea-coherent-data](https://registry.opendata.aws/synthea-coherent-data/).
- Cite: Walonoski J, Hall D, Bates KM, Farris MH, Dagher J, Downs ME, Sivek RT, Wellner B,
  Gregorowicz A, Hadley M, Campion FX, Levine L, Wacome K, Emmer G, Kemmer A, Malik M,
  Hughes J, Granger E, Russell S. The "Coherent Data Set": Combining Patient Data and Imaging in
  a Comprehensive Synthetic Health Record. *Electronics*. 2022; 11(8):1199.
  [doi:10.3390/electronics11081199](https://doi.org/10.3390/electronics11081199)

### What was changed

`pipeline/make_providers.py` (with `pipeline/providers.toml`) made these changes to one
patient's FHIR record (Patient.id `68c6bb41-0ce1-0e78-929d-cfe07f65db03`):

- Only the patient's demographic details, encounters and observations are kept. Other
  resource types, the observations with no value and the waveform data are left out.
- The organisations, clinicians and locations of the source (which come from a public
  directory of real providers) are replaced by four **fictional** providers and clinicians,
  with fictional towns, streets, 555 phone numbers and `example.org` web addresses. Map
  coordinates are dropped. The digits Synthea appends to generated names are dropped.
- The record is split across the four providers, each with its own record ids and its own way
  of writing the patient's details (name order and case, address abbreviations, phone format,
  a missing field). One provider writes visit and result dates without the time of day.
- A few visits and results are held by two providers (overlaps), and two providers hold a
  different street address and one a different phone number (both fictional) for the patient,
  so that there is something to reconcile.
- No clinical content (codes, values, times, reasons) is invented, changed or interpreted.

`reconcile/reconcile.py` then reconciles the four providers' records with
[Concilium](https://github.com/JJBon/concilium) (Apache-2.0) into the JSON in
`public/reconciled/`.

## Synthetic data, not medical advice

Everything in this application is synthetic and fictional. It is a demonstration of record
reconciliation, not a medical record, and nothing in it is medical advice.
