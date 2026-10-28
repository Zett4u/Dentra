# ADR: Three-System Boundary (V1 / V2 / Xoftware X)

Status: **PROPOSED**, awaiting owner approval. Date 2026-10-28. Extends `APPROVED-XOFTWARE-DENTRA-BOUNDARIES.md` (not replaced).

## Decision
| System | Role | Authority over | Writable by Gate 0? |
|---|---|---|---|
| V1 `ProjectClinic - Copy` | Workflow reference | nothing for V2; no data, no code copied wholesale | No |
| V2 DENTRA | Deliverable | patients, staff permissions, branches, appointments, visits, records, images, patient portal identity, clinical billing | Docs only |
| Xoftware X | Control plane (Stage 2) | staff identity (OIDC), organization registry, SaaS subscription, signed entitlement, bootstrap | No |

## Rules
1. V1 reuse = business processes and terminology. Code reuse only after license/ownership, SQL-injection, and dependency review (V1 has ~72 files with string-built SQL; see V1 inventory §5).
2. No V1 data (`database/*.sql`, dumps) is imported, opened, or used in V2 dev. A separate, clinic-authorized cutover assessment is required.
3. Tenant isolation is on from the first V2 line. Stage 1 runs inside one seeded synthetic tenant with real tenant/branch scopes; it is not a single-tenant fork.
4. Staff login in Stage 1 = dev/test-only harness, impossible when `APP_ENV=production`; no mock OIDC callback, no auto-enroll.
5. Patient identities stay local to DENTRA. Xoftware `organizations[]` claims never grant local roles.
6. Clinical billing never touches Xoftware subscription billing and vice-versa (separate tables, services, vocabulary).
7. Webhook from Xoftware = authenticated notification only (Stage 2 corrects `WebhookController.php:105-150`).
8. Xoftware ID tokens carry no `jti` (observed in prior reconciliation); entitlement assertions have separate `jti` rules.

## Consequences / risks
- Dual vocabulary: V1 `doctor` = V2 "Dentist"; V1 `staff` = V2 "Reception/Billing". Maintain a glossary in the parity matrix.
- Stage 1 cannot be called SaaS-ready.
- Hard stop: any change to V1 or Xoftware needs a separate explicit authorization.
