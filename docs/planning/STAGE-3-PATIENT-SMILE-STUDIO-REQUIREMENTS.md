# Stage 3: Patient Experience & Smile Studio Requirements (PLANNED, nothing exists)

Date 2026-10-28. Direction: smart **treatment-option recommendations**, not diagnosis. Scope amendment pending dentist/adviser acceptance. Code today: none of this exists.

## Scope by increment
| Inc | Feature | Prio | Key constraints |
|---|---|---|---|
| 3A | Local patient/guardian portal, appointment self-service, released records/balances, PWA (installable, not offline-first) | P0 | `PatientPortalDelegation` exists; manual contingency, no offline chart edits |
| 3B | Rules-first goal→option explorer + dentist helper | P0 | versioned catalog: category (braces/aligners, whitening, fillings/pasta, bonding, veneers), plain-language purpose, caveats, alternatives, references, reviewer, review date, expiry, allowed claims |
| 3B | Optional LLM only to rephrase approved content | P1 | server-side schema/output validation, deterministic fallback, no PHI to providers without approval, injection tests |
| 3C | 2D Smile Studio: consented photo, crop/rotate, manual bracket/elastic overlays, colors, undo, before/after slider, saved versions, EXIF strip | P0 | label "virtual illustration"; mobile accessible |
| 3C | Whitening illustration | P1 | after editor |
| 3C | Veneer / live AR | P2 | only after P0 usable on clinic devices |
| 3D | Simulated history (watermarked versions) vs **real** progression (dentist-confirmed visit photos, hash/provenance, patient release) | P0 | never share storage path or UI; no fabricated % |

## Safety rules (release-critical)
No "you qualify", "best for your bite", confidence percentages, diagnosis, X-ray/photo interpretation, cost invention. Dentist finalizes plan; every suggestion logs catalog version, reviewer, feedback. Required negative tests: v4 §9 list (best-braces-without-exam, minors, swelling/pain, chipped tooth veneer vs whitening, filling/pasta confusion, existing restorations, photo-diagnosis requests, cost hallucination, prompt injection, missing approved knowledge).

## Dependencies
Role/consent model (S1-03), media storage decision (D-07), RA 10173 privacy notices, clinician catalog reviewer (**TBD owner**), portal sessions separate from staff OIDC.

## Open-source candidates: see `docs/security/OPEN-SOURCE-AND-CLOUDFLARE-SKILL-ADOPTION-REVIEW.md` (all EVALUATE).
Approvals required: dentist (catalog, wording), adviser (scope amendment), clinic privacy owner (photos, retention, AI provider).
