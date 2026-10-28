# Role and Capability Matrix (PROPOSED: requires clinic confirmation, D-05)

Date 2026-10-28. Nothing here is implemented. Observed today: `TenantMembership.role` values `org_owner` and `admin` (`app/Models/TenantMembership.php:56,61`), `BranchMembership`, `ExternalIdentity`, policies in `app/Policies/`, `PatientPortalDelegation`. The five categories in the paper (and master plan §3) are **personas**, not five equivalent role rows: each persona is the composition of the layers below.

## 1. Layers (kept separate on purpose)
| Layer | Question it answers | Authority / store | Granted by | Never derived from |
|---|---|---|---|---|
| L1 Central identity | Who is this staff person? | Xoftware X OIDC (Stage 2); `external_identities(issuer, subject)` | Xoftware | n/a |
| L2 Tenant membership | Does this person belong to this clinic org? | DENTRA `TenantMembership` (standing: owner / admin / staff) | Clinic owner/admin in DENTRA (invitation) | OIDC `organizations[]` claims, email match |
| L3 Branch membership | Which branches may they act in? | DENTRA `BranchMembership` | Clinic admin | tenant standing alone |
| L4 Clinical capability | What clinical/financial actions are allowed? | DENTRA capability grants tied to a **practice profile** (e.g., verified dentist profile, reception profile) | Clinic admin; dentist profile needs clinic verification of licensure (process TBD) | OIDC claims, "admin" standing |
| L5 Patient portal authentication | Who is logging in as a patient/guardian? | DENTRA-local patient identity and sessions (not Xoftware) | Patient invitation/registration, clinic verification | staff identities |
| L6 Patient-record authorization | May this actor see **this** patient's data? | Policy decision: tenant + branch scope + relationship (treating/assigned dentist, appointment context, guardian delegation, patient release/consent) | Care relationship + consent | role label alone |
Platform/system administration is a separate operator plane (Xoftware/infra), **outside L2–L6**: no standing clinical capability in any tenant. Support access only via time-boxed, audited, tenant-approved grants (existing `TenantSupportAccessGrant`, `SupportAccessBoundaryTest`: re-verify).

## 2. Personas mapped to layers
| Persona | L2 standing | L3 | L4 profile | L5 | Notes |
|---|---|---|---|---|---|
| Platform / system admin | none (operator plane) | none | none | n/a | infrastructure, backups, incident response; no routine plaintext record access (plan §3) |
| Clinic owner/admin | owner/admin | assigned | admin profile (no clinical-media capability by default) | n/a | manages staff, branches, catalog, config; **no implicit right to confidential clinical media** |
| Dentist | staff | assigned | dentist profile | n/a | clinical authority; decisions are theirs alone |
| Reception / billing | staff | assigned | reception profile | n/a | scheduling, check-in, billing; no confidential images/X-rays by default |
| Patient / guardian | none | none | none | local portal | own record only; guardian via delegation |

## 3. Capability matrix (A = allowed, O = own/assigned scope only, R = if released/consented, X = denied, ? = clinic decision)
Scope for every "A/O" is **tenant + branch** boundary first.
| Capability | Platform admin | Clinic owner/admin | Dentist | Reception/billing | Patient/guardian |
|---|---|---|---|---|---|
| Manage tenant users/memberships | X | A | X | X | X |
| Manage branches/config/catalog | X | A | X | X | X |
| Create/search patients (demographics) | X | A | A | A | O (self) |
| View sensitive demographic fields | X | ? | O | ? | O |
| Book/reschedule/cancel appointments | X | A | O (own schedule) | A | O (requests) |
| Check-in / manage queue | X | A | O | A | X |
| Start/complete visit | X | X | O | X | X |
| Clinical notes / diagnosis / odontogram | X | X | O (treating) | X | R |
| Correct clinical entry (audited amendment) | X | X | O (author) | X | X |
| Upload / view X-rays and clinical photos | X | X | O (treating) | ? default X | R |
| Approve treatment plan | X | X | O | X | X |
| Create invoice / record payment | X | A | view | A | view own |
| Void / adjust payment (audited) | X | A | X | ? | X |
| Patient portal data (balances, released docs) | X | X | X | X | O |
| Smile Studio submission: create | X | X | X | X | O |
| Smile Studio submission: review | X | X | O (assigned) | metadata only ? | O |
| Approve procedure catalog content | X | A (publish) | A (clinical review required) | X | X |
| Export/delete tenant data | X (no) | A (policy, audited) | X | X | O (own, per privacy policy) |
| Read audit log | X (own ops only) | A | own actions | X | own access history ? |
| Operate infrastructure/backups | A | X | X | X | X |

## 4. Rules (testable)
1. No capability is ever granted from an OIDC claim or email match.
2. Platform admin has zero rows in the clinical section; tested by a negative suite for each clinical route.
3. "Owner/admin" standing ≠ clinical capability (L2 ≠ L4).
4. Every L4 grant is tenant- and branch-scoped; no cross-tenant or cross-branch inference.
5. Every patient-record read passes L6 (relationship + consent), not just a role.
6. Guardian access uses an explicit, revocable delegation with scope and expiry (existing `PatientPortalDelegation` to be reviewed).
7. Reception access to confidential media/X-rays is denied by default (plan §3) and changes only by clinic-approved capability.
8. Support access to clinical data requires tenant-approved, time-limited, audited grant.
9. Dentist profile creation is a local, audited act, never automatic.

## 5. Items needing clinic confirmation (D-05)
Sensitive field visibility by role; reception metadata of Smile Studio requests; billing void authority; admin viewing of audit logs; whether the clinic admin can also be a dentist (dual profile); guardian age thresholds; patient-visible audit history; multi-dentist-shared patients.

## 6. Test plan outline (Sprint 1B)
Matrix-driven feature test: for each (persona × capability × scope: own tenant/other tenant, own branch/other branch, treating/non-treating), assert expected allow/deny, with synthetic data only; plus capability cache eviction test; plus "OIDC claim cannot elevate" test (Stage 2 hook, stubbed now).
