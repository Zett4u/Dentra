# Six-Module Gap Matrix (evidence from file listing and route inspection; code not exhaustively read)

| Module | Status | Evidence / gap |
|---|---|---|
| M1 User & Access | **PARTIAL** | `User`, `TenantMembership`, `BranchMembership`, `ExternalIdentity`, Sanctum, policies (`app/Policies/*`), `SecurityHeaders`, tenant/branch isolation tests. Gap: roles are tenant roles (e.g. `staff`), not the 5 DENTRA roles; no password reset/throttling verified; audit-event log UNVERIFIED. |
| M2 Appointments & follow-up | **MISSING** | No appointment model/table/route. Only `ReminderInstance`/reminder engine (infrastructure for reminders). |
| M3 Treatment lifecycle | **MISSING** | No queue/check-in/visit models. |
| M4 Electronic dental records | **PARTIAL** | `Patient` (encrypted PII fields, chart numbers, households), `/documents/download` route and `MedicalDocument` contracts/service. Gap: no odontogram, notes, treatment plans, X-ray upload/viewer. Document storage details UNVERIFIED. |
| M5 Billing & payments | **MISSING** | No invoice/payment tables. |
| M6 Patient portal | **PARTIAL** | Portal invitations/delegations tables, `PatientPortalTest`, push/SSE/notifications. No frontend, no PWA, no appointment requests; AI Smile Studio absent. |
| AI Smile Studio | **MISSING** | Nothing present. |

Cross-cutting present: notifications/outbox, consent events, webhooks (idempotent), data export, subscriptions (likely out of DENTRA scope; D-01).

# Permission Matrix (target; NOT implemented yet)
| Capability | SysAdmin | Clinic Admin | Dentist | Reception | Patient |
|---|---|---|---|---|---|
| Manage users/roles | maintenance only | yes | no | no | no |
| Clinical notes / X-rays | **no** | no | yes (own patients) | no | own, if released |
| Appointments | no | yes | own schedule | yes | own requests |
| Billing | no | yes | view | yes | own |
| Smile Studio submissions | no | no | review | no (no photo access) | own |
Needs clinic confirmation (D-05).
