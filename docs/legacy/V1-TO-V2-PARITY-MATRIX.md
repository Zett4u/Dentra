# V1 → V2 Parity Matrix

Date 2026-10-28. V2 status values: IMPLEMENTED (code+test observed) / PARTIAL / MISSING / UNVERIFIED. "Tested" requires a test run; **no tests were run in Gate 0**. The only test evidence is the RI-01.1 report (168 passed, 701 assertions, `docs/decisions/RI-01-1-GATE-DECISION.md`), which is historical, not present-day proof.

V2 observed inventory: 33 migrations (`database/migrations/2026_01_01_0000NN_*`): tenants, branches, users, external_identities, tenant/branch memberships, tenant_subscriptions, data_exports, chart sequences, patients, patient_branch_assignments, households(+members), portal invitations/delegations, sse_events, notifications(+deliveries, templates, quotas, consents), push_subscriptions, reminder_instances, webhooks, support-access grants, provider configs. Models: `app/Models/*` (29). Policies: `BasePolicy, BranchPolicy, DataExportPolicy, PatientPolicy, TenantPolicy`. API: `routes/api.php` (116 lines). Frontend: `resources/js/app.js`, one Blade `welcome` view. **No clinical tables exist** (no appointments, queue, visits, records, invoices).

| # | V1 capability (evidence) | Module | V2 state (evidence) | Gap / difference | Req. ID | Test needed |
|---|---|---|---|---|---|---|
| 1 | Staff login/roles admin·doctor·staff·patient (`users.role`) | M1 | PARTIAL: `User`, Sanctum, `TenantMembership.role` (`org_owner`,`admin`…, `TenantMembership.php:56,61`), `BranchMembership`, `CapabilityResolver` tests | V2 roles ≠ DENTRA 5 roles; no dentist/reception/patient role definition in code; OIDC login blocked (Stage 2) | R-M1-01..03 | role×capability negative matrix |
| 2 | Account suspension, login history, audit logs | M1 | UNVERIFIED: `app/Services/Audit` exists | Audit content/coverage not read | R-M1-04 | audit assertion tests |
| 3 | Patient create/edit/search/assign (`staff_create_patient.php`, `ajax_get_patients.php`) | M4 | PARTIAL: `Patient`, `PatientPolicy`, chart-number sequence, `PatientTenantIsolationTest` | No registry UI/API for CRUD+search+duplicates; check API exists (`routes/api.php` has no patient routes) | R-M4-01 | CRUD, duplicate, cross-tenant/branch |
| 4 | Households/guardians | M6 | PARTIAL: `Household`, `HouseholdMember`, portal delegations | no UI/flows | R-M6-02 | guardian access tests |
| 5 | Appointments fixed/open/walk-in, statuses | M2 | **MISSING** | whole domain | R-M2-01..04 | conflict, race, state-machine |
| 6 | Doctor weekly schedule, exceptions, leaves | M2 | **MISSING** | whole domain | R-M2-05 | availability calc, timezone |
| 7 | Confirmation tokens, reminders, recalls | M2/M6 | PARTIAL: `ReminderInstance`, notification outbox, `ReminderActionController`, token action route (`routes/api.php:98`), consents | no appointment source; email/SMS/push providers abstracted (RuntimeTests) | R-M2-06 | reminder-appointment linkage |
| 8 | Calendar export (`ics_export.php`) | M2 | MISSING | P2 | R-M2-07 | — |
| 9 | Check-in + queue tickets + walk-in | M3 | MISSING (SSE infra exists: `SseEvent`, `SseStreamController`) | domain missing | R-M3-01..03 | state transitions, daily counters |
| 10 | Visits open/complete/revert; historical visit | M3 | MISSING | revert rules need clinic decision | R-M3-04 | audit on revert |
| 11 | Doctor claim/release/transfer | M3 | MISSING | clinic to confirm still needed | R-M3-05 | — |
| 12 | Clinical notes + amendments | M4 | MISSING | amendments pattern worth keeping | R-M4-02 | immutable amendment trail |
| 13 | Odontogram + findings + treatment ledger | M4 | MISSING | candidate OSS in review doc | R-M4-03 | tooth state patient-switch residue |
| 14 | Visit attachments / X-ray upload | M4 | PARTIAL: `MedicalDocumentStorageInterface`, `/documents/download` (`routes/api.php:75`), `MedicalDocumentSecurityTest` | no upload, viewer, malware/MIME policy; storage provider undecided (D-07) | R-M4-04 | BOLA, signed URL, MIME |
| 15 | Prescriptions, templates | M4 | MISSING | scope check with dentist | R-M4-05 | — |
| 16 | Invoices/items, void | M5 | MISSING | whole domain | R-M5-01 | money rounding, void audit |
| 17 | Partial payments + transactions | M5 | MISSING | idempotency required | R-M5-02 | duplicate-apply, concurrency |
| 18 | Ortho contracts + installments | M5 | MISSING | schedule model vs V1 monthly-only | R-M5-03 | balance recompute |
| 19 | Packages | M5 | MISSING | confirm necessity | R-M5-04 | — |
| 20 | Receipts (email) | M5 | MISSING | numbering rules | R-M5-05 | — |
| 21 | Patient dashboard/records/notifications | M6 | PARTIAL: portal invitations, delegations, notifications | no UI, no appointment self-service | R-M6-01 | portal ownership |
| 22 | Web push, PWA | M6 | PARTIAL: `PushSubscription` + `PushPrivacyTest`; PWA absent | manifest/service worker missing | R-M6-03 | — |
| 23 | SMS gateway, chat | extra | PARTIAL (providers) / MISSING chat | scope decision | CR | — |
| 24 | Reports | extra | MISSING | only essential views | R-RPT-01 | — |
| 25 | Data export | cross | IMPLEMENTED: `DataExport`, `DataExportTest`, policy | — | R-X-01 | re-run |
| 26 | Tenant/branch isolation | cross | IMPLEMENTED (reported): 22 tenant tests | present-day rerun needed | R-X-02 | rerun |

## Net finding
V2 is a **foundation** (identity, tenancy, patients, notifications, security) with **zero clinical workflow domains**. Stage 1 therefore builds M2, M3, M4(clinical), M5 from scratch in V2 conventions, using V1 as workflow reference only. The existing `docs/planning/MODULE_GAP_MATRIX.md` is consistent with this (it rated M2/M3/M5 MISSING); this file adds V1 traceability.
