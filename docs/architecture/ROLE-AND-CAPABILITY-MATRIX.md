# DENTRA V2 — Role and Capability Matrix (Stage 1 / S1-03 Verified)

**Last Updated:** 2026-10-28 (Post-S1-03 Implementation)  
**Status:** Foundation Implemented & Verified in `feature/s1-03-clinic-capabilities`  
**Test Suite:** `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` (14 tests, 115 assertions)  

---

## 1. Architectural Layers

The DENTRA V2 authorization engine rejects flat, monolithic role models. The system evaluates authorization across six explicit, non-interchangeable layers:

| Layer | Question it answers | Authority / Store | Granted by | Invariant / Never derived from |
|---|---|---|---|---|
| **L1 Central Identity** | Who is this staff person centrally? | Xoftware X OIDC; `external_identities(issuer, subject)` | Xoftware central IdP | Never grants tenant access or clinical standing directly |
| **L2 Tenant Standing** | Does this person belong to this clinic tenant? | DENTRA `TenantMembership` (`org_owner`, `admin`, `doctor`, `staff`, `patient`) | Clinic Owner / Admin invitation | Never derived from OIDC claims, email domain matches, or SaaS tier |
| **L3 Branch Scope** | Which clinic branches may they practice/work in? | DENTRA `BranchMembership` | Clinic Admin / Branch assignment | Never inferred from tenant membership alone (except org admin bypass) |
| **L4 Practice Profile** | What professional capabilities are certified? | Local Practice Profile (e.g., `DentistProfile`) | Verified licensure / Clinic credentialing | Never inferred from role string alone; requires `verified` + `active` status |
| **L5 Portal Identity** | Who is authenticating on the patient portal? | DENTRA local patient account (`users` + `patients`) | Patient invitation / verification | Completely segregated from staff credentials and internal directory |
| **L6 Resource & Delegation** | May this actor access **this specific** record? | Policy evaluation: tenant + branch + care relationship + active delegation | Care relationship / Guardian delegation | Never granted by role label alone; requires tenant + branch match |

Platform / System Administration exists exclusively in an external operator plane (`users.role = 'system'`), completely outside L2–L6. Platform administrators are strictly denied default access to patient clinical files, notes, odontograms, or radiographs.

---

## 2. Layered Persona Definitions

| Persona | L1 Identity | L2 Tenant Standing | L3 Branch Scope | L4 Practice Profile | L5 Portal Standing | Operational Scope & Guardrails |
|---|---|---|---|---|---|---|
| **Platform System Admin** | Central ops | None (operator plane) | None | None | None | Infrastructure, migrations, backups. Strictly denied clinical and patient records. |
| **Clinic Owner / Admin** | Central staff | `org_owner` / `admin` | Tenant-wide bypass | Admin profile | None | Practice config, staff invites, branch management, billing adjustments. **Zero default access to clinical records, notes, odontograms, or X-rays.** |
| **Dentist** | Central staff | `doctor` | Explicit branch membership | `DentistProfile` (`verified`, `active`) | None | Comprehensive clinical capabilities (notes, odontograms, X-rays, treatment plans, visits). Requires verified local profile. |
| **Reception / Billing** | Central staff | `staff` | Explicit branch membership | Staff profile | None | Patient intake, appointments, queue, cashiering, limited clinical summaries. **Voiding invoices and X-rays denied by default.** |
| **Patient / Guardian** | Local portal | `patient` | Assigned primary/secondary | None | Self / Guardian delegation | Self-access to own profile and released records; guardian access via time-limited, revocable delegation. |

---

## 3. Detailed Role & Capability Matrix

### Legend:
- **Implemented & Tested [V]:** Enforced in code and verified by automated regression tests in MySQL 8.4.
- **Clinic Approval Pending [P]:** Safely bounded and blocked by default pending clinic governance confirmation (D-05).
- **Proposed [PR]:** Architectural blueprint for future module sprints (e.g., Smile Studio, procedure catalog).
- **Blocked [B]:** Dependent on unapproved permissions or future integrations; execution blocked.

| Capability Name | Status | Platform Admin | Clinic Admin / Owner | Verified Dentist | Reception / Billing Staff | Patient / Guardian | Enforcement & Invariant Rules |
|---|---|---|---|---|---|---|---|
| `users.manage` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Clinic admin operational control. |
| `branches.manage` | **Implemented & Tested [V]** | Denied (X) | Owner only (A) | Denied (X) | Denied (X) | Denied (X) | Reserved strictly for `org_owner`. |
| `settings.manage` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Clinic operational settings. |
| `services.manage` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Practice procedure fee and service catalog. |
| `patients.list` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Blocked when subscription is EXPIRED. |
| `patients.view` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Branch / Assigned | Branch / Assigned | Own record only | Demographics. Cross-branch blocked for staff/doctor without assignment. |
| `patients.create` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Operational intake. Blocked when subscription is EXPIRED. |
| `patients.edit` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Branch / Assigned | Branch / Assigned | Own record only | Patient may edit own contact demographics. Blocked in EXPIRED state. |
| `patients.archive` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Soft-delete subject to 7-year statutory retention lock. |
| `patients.restore` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Restoration of archived patient charts. |
| `clinical_records.read` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | **Requires verified DentistProfile.** Admin & Reception strictly blocked. |
| `clinical_records.write` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Requires verified DentistProfile. Blocked in EXPIRED state. |
| `clinical_records.read_limited` | **Implemented & Tested [V]** | Denied (X) | Denied (X) | Allowed (A) | Allowed (A) | Denied (X) | Non-confidential summary (alerts, allergies) for front-desk safety. |
| `clinical_records.read_own` | **Implemented & Tested [V]** | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Released clinical summaries viewable by authenticated patient. |
| `clinical_notes.read` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Confidential clinical SOAP notes. Dentist only. |
| `clinical_notes.write` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Dentist notes creation. Requires verified DentistProfile. |
| `odontogram.read` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Full tooth-level diagnostic chart. Dentist only. |
| `odontogram.write` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Diagnostic updates and conditions. Dentist only. |
| `xrays.view` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied [P]** | Denied (X) | Full radiographic images. **Reception access denied pending clinic approval.** |
| `xrays.upload` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied [P]** | Denied (X) | Radiograph ingestion. **Reception access denied pending clinic approval.** |
| `treatment_plans.create` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Clinical treatment proposals. Dentist only. |
| `treatment_plans.approve` | **Implemented & Tested [V]** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Treatment plan clinical authorization. Dentist only. |
| `visits.open` | **Implemented & Tested [V]** | Denied (X) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Encounter commencement. Dentist only. |
| `visits.complete` | **Implemented & Tested [V]** | Denied (X) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Encounter completion and sign-off. Dentist only. |
| `appointments.create` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | In-clinic booking and scheduling. |
| `appointments.view_own` | **Implemented & Tested [V]** | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Patient portal appointment requests and viewing. |
| `queue.view` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Daily waiting room queue monitoring. |
| `queue.manage` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Patient check-in and queue progression. |
| `billing.view` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Invoice ledger view within tenant. |
| `billing.write` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Denied (X) | Allowed (A) | Denied (X) | Invoice generation and payment recording. |
| `billing.process_payment` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Denied (X) | Allowed (A) | Denied (X) | Cashier payment receipting. |
| `billing.void_invoice` | **Implemented & Tested [V]** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | **Denied [P]** | Denied (X) | Invoice voiding/reversals. **Staff voiding denied pending clinic approval.** |
| `data.export` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Encrypted zip export. Guaranteed available even in EXPIRED state. |
| `reports.view` | **Implemented & Tested [V]** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Aggregate operational reporting. |
| `patient_portal.delegated_view` | **Implemented & Tested [V]** | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Guardian delegation | Verified active delegation. Fails closed on expiry or revocation. |
| `smile_studio.submit` | **Proposed [PR]** | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Patient aesthetic simulation intake (Stage 1 M5). |
| `smile_studio.review` | **Proposed [PR]** | Denied (X) | Denied (X) | Assigned dentist | Denied [P] | Denied (X) | Clinical review of aesthetic simulations (Stage 1 M5). |

---

## 4. Invariants & Security Rules Verified in S1-03

1. **Central Claim Isolation (OIDC Elevation Immunity):**  
   External tokens and identities (e.g. `ExternalIdentity`) cannot grant clinical standing or elevate roles. DENTRA V2 resolves roles and capabilities solely against verified local database tables (`tenant_memberships`, `branch_memberships`, and `dentist_profiles`).
2. **Platform Administrator Segregation:**  
   Users with platform role `system` operate purely on infrastructure. They are systematically blocked by default from clinical records, notes, odontograms, radiographs, visits, and patient demographic profiles.
3. **Dentist Practice Credentialing Requirement:**  
   Possessing a `TenantMembership` with role `doctor` is necessary but not sufficient. Clinical capabilities (`clinical_records.*`, `clinical_notes.*`, `odontogram.*`, `xrays.*`, `visits.*`, `treatment_plans.*`) require an active, verified `DentistProfile` (`verification_status = 'verified'` and `status = 'active'`). Unverified, suspended, or revoked profiles immediately fail closed.
4. **Clinic Admin Clinical Boundary:**  
   Clinic Administrators and Organization Owners hold operational governance over staff, billing, catalog, and branches, but possess **zero implicit capability to read or modify private clinical records, confidential dentist notes, odontograms, or radiographs**.
5. **Front-Desk / Reception Least-Privilege Safeguards:**  
   Receptionists hold operational intake and billing receipting capabilities. Unresolved permissions—specifically voiding invoices and viewing/uploading radiographic images—are **denied by default** pending formal clinic governance approval (D-05).
6. **Branch Context Isolation:**  
   Staff and dentists assigned to Branch A cannot access patients assigned exclusively to Branch B. Cross-branch access is strictly denied unless the caller holds an active membership in the target branch or an authorized organization administrator bypass.
7. **Immediate Cache Eviction:**  
   Capability evaluations are cached for high-performance request pipelines and feature gates. Any change in user standing, profile verification, or tenant subscription invokes `invalidateUser($userId)` or `invalidateTenant($tenantId)`, clearing cached results across all cache storage drivers.
