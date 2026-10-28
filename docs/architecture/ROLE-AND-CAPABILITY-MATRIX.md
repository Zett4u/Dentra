# DENTRA V2 — Role and Capability Matrix (Stage 1 / S1-03.1 Security Hardened)

**Last Updated:** 2026-10-28 (Post-S1-03.1 Security Hardening)  
**Status:** Security Hardened & Verified in `feature/s1-03-clinic-capabilities`  
**Test Suite:** `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` (23 tests, 136 assertions)  
**Full Regression:** 199 tests, 867 assertions (100% passing)  

---

## 1. Architectural Layers

The DENTRA V2 authorization engine rejects flat, monolithic role models. The system evaluates authorization across six explicit, non-interchangeable layers:

| Layer | Question it answers | Authority / Store | Granted by | Invariant / Never derived from |
|---|---|---|---|---|
| **L1 Central Identity** | Who is this staff person centrally? | Xoftware X OIDC; `external_identities(issuer, subject)` | Xoftware central IdP | Never grants tenant access or clinical standing directly |
| **L2 Tenant Standing** | Does this person belong to this clinic tenant? | DENTRA `TenantMembership` (`org_owner`, `admin`, `doctor`, `staff`, `patient`) | Clinic Owner / Admin invitation | Never derived from OIDC claims, email domain matches, or SaaS tier |
| **L3 Branch Scope** | Which clinic branches may they practice/work in? | DENTRA `BranchMembership` | Clinic Admin / Branch assignment | Never inferred from tenant membership alone (except org admin bypass) |
| **L4 Practice Profile** | What professional capabilities are certified? | Local Practice Profile (`DentistProfile`) | Verified licensure / Clinic credentialing | Never inferred from role string alone; requires `verified` + `active` status with non-null `verified_at` and null `revoked_at` |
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

### Classification Status Definitions:
- **UNIT/INTEGRATION TESTED:** Implemented in code, enforced in policies/services, and verified by automated PHPUnit integration suites under MySQL 8.4 harness.
- **END-TO-END VERIFIED:** Validated across full request cycle (HTTP middleware, context binding, session, database, cache).
- **CLINIC APPROVAL PENDING:** Safely bounded and fail-closed by default pending formal clinic governance confirmation (e.g. Decision D-05). Technical resolution G0-05 implemented, but operational sign-off remains open.
- **PROPOSED:** Architectural specification for future stage milestones (e.g. Smile Studio AI, procedure catalogs). Not yet executable in current runtime.
- **BLOCKED:** Dependent on unapproved permissions, external legal opinions, or incomplete upstream prerequisites. Execution blocked.

| Capability Name | Status | Platform Admin | Clinic Admin / Owner | Verified Dentist | Reception / Billing Staff | Patient / Guardian | Enforcement & Invariant Rules |
|---|---|---|---|---|---|---|---|
| `users.manage` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Clinic admin operational control. |
| `branches.manage` | **UNIT/INTEGRATION TESTED** | Denied (X) | Owner only (A) | Denied (X) | Denied (X) | Denied (X) | Reserved strictly for `org_owner`. |
| `settings.manage` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Clinic operational settings. |
| `services.manage` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Practice procedure fee and service catalog. |
| `patients.list` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Blocked when subscription is EXPIRED. |
| `patients.view` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Branch / Assigned | Branch / Assigned | Own record only | Demographics. Cross-branch blocked for staff/doctor without assignment. |
| `patients.create` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Operational intake. Blocked when subscription is EXPIRED. |
| `patients.edit` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Branch / Assigned | Branch / Assigned | Own record only | Patient may edit own contact demographics. Blocked in EXPIRED state. |
| `patients.archive` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Soft-delete subject to statutory retention lock (see Section 5). |
| `patients.restore` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Restoration of archived patient charts. |
| `clinical_records.read` | **UNIT/INTEGRATION TESTED** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | **Requires verified DentistProfile.** Admin & Reception strictly blocked. |
| `clinical_records.write` | **UNIT/INTEGRATION TESTED** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Requires verified DentistProfile. Blocked in EXPIRED state. |
| `clinical_records.read_limited` | **UNIT/INTEGRATION TESTED** | Denied (X) | Denied (X) | Allowed (A) | Allowed (A) | Denied (X) | Limited to emergency safety summary (allergies, medical alerts). Confidential history redacted. |
| `clinical_records.read_own` | **UNIT/INTEGRATION TESTED** | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Released clinical summaries viewable by authenticated patient. |
| `clinical_notes.read` | **UNIT/INTEGRATION TESTED** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Confidential clinical SOAP notes. Dentist only. |
| `clinical_notes.write` | **UNIT/INTEGRATION TESTED** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Dentist notes creation. Requires verified DentistProfile. |
| `odontogram.read` | **UNIT/INTEGRATION TESTED** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Full tooth-level diagnostic chart. Dentist only. |
| `odontogram.write` | **UNIT/INTEGRATION TESTED** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Diagnostic updates and conditions. Dentist only. |
| `xrays.view` | **CLINIC APPROVAL PENDING** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied [P]** | Denied (X) | Full radiographic images. **Reception access denied pending clinic approval (D-05).** |
| `xrays.upload` | **CLINIC APPROVAL PENDING** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied [P]** | Denied (X) | Radiograph ingestion. **Reception access denied pending clinic approval (D-05).** |
| `treatment_plans.create` | **UNIT/INTEGRATION TESTED** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Clinical treatment proposals. Dentist only. |
| `treatment_plans.approve` | **UNIT/INTEGRATION TESTED** | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Treatment plan clinical authorization. Dentist only. |
| `visits.open` | **UNIT/INTEGRATION TESTED** | Denied (X) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Encounter commencement. Dentist only. |
| `visits.complete` | **UNIT/INTEGRATION TESTED** | Denied (X) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Encounter completion and sign-off. Dentist only. |
| `appointments.create` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | In-clinic booking and scheduling. |
| `appointments.view_own` | **UNIT/INTEGRATION TESTED** | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Patient portal appointment requests and viewing. |
| `queue.view` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Daily waiting room queue monitoring. |
| `queue.manage` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Patient check-in and queue progression. |
| `billing.view` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Invoice ledger view within tenant. |
| `billing.write` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Denied (X) | Allowed (A) | Denied (X) | Invoice generation and payment recording. |
| `billing.process_payment` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Denied (X) | Allowed (A) | Denied (X) | Cashier payment receipting. |
| `billing.void_invoice` | **CLINIC APPROVAL PENDING** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | **Denied [P]** | Denied (X) | Invoice voiding/reversals. **Staff voiding denied pending clinic approval (D-05).** |
| `data.export` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Encrypted zip export. Guaranteed available even in EXPIRED state. |
| `reports.view` | **UNIT/INTEGRATION TESTED** | Denied (X) | Allowed (A) | Allowed (A) | Allowed (A) | Denied (X) | Aggregate operational reporting. |
| `patient_portal.delegated_view` | **UNIT/INTEGRATION TESTED** | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Guardian delegation | Verified active delegation. Fails closed on expiry or revocation. |
| `smile_studio.submit` | **PROPOSED** | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Patient aesthetic simulation intake (Stage 1 M5). |
| `smile_studio.review` | **PROPOSED** | Denied (X) | Denied (X) | Assigned dentist | Denied [P] | Denied (X) | Clinical review of aesthetic simulations (Stage 1 M5). |

---

## 4. Invariants & Security Rules Verified in S1-03 & S1-03.1

1. **Central Claim Isolation (OIDC Elevation Immunity):**  
   External tokens and identities (e.g. `ExternalIdentity`) cannot grant clinical standing or elevate roles. DENTRA V2 resolves roles and capabilities solely against verified local database tables (`tenant_memberships`, `branch_memberships`, and `dentist_profiles`).
2. **Platform Administrator Segregation:**  
   Users with platform role `system` operate purely on infrastructure. They are systematically blocked by default from clinical records, notes, odontograms, radiographs, visits, and patient demographic profiles.
3. **Dentist Practice Credentialing Invariants:**  
   Possessing a `TenantMembership` with role `doctor` is necessary but not sufficient. Clinical capabilities (`clinical_records.*`, `clinical_notes.*`, `odontogram.*`, `xrays.*`, `visits.*`, `treatment_plans.*`) require an active, verified `DentistProfile`.
   - **Self-Verification Blocked:** Dentists attempting to self-verify throw `DomainException('DENTIST_CANNOT_SELF_VERIFY')`.
   - **Operator Plane Verification Blocked:** Platform admins attempting to credential dentists throw `DomainException('PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST')`.
   - **Cross-Tenant Credentialer Blocked:** Verifiers must hold active `org_owner` or `admin` standing in the specific clinic tenant (`DomainException('UNAUTHORIZED_CREDENTIALER')`).
   - **Mass-Assignment Guard:** Credentialing attributes (`verification_status`, `verified_at`, `verified_by_user_id`, `revoked_at`, `revoked_by_user_id`, `status`) are guarded against mass-assignment and parameter tampering.
   - **Revocation Audit Trail:** Revocations record `revoked_at` timestamp, `revoked_by_user_id` foreign key, and reset status to `inactive`.
4. **Clinic Admin Clinical Boundary:**  
   Clinic Administrators and Organization Owners hold operational governance over staff, billing, catalog, and branches, but possess **zero implicit capability to read or modify private clinical records, confidential dentist notes, odontograms, or radiographs**.
5. **Front-Desk / Reception Least-Privilege Safeguards & D-05 Governance:**  
   Receptionists hold operational intake and billing receipting capabilities. Unresolved permissions—specifically voiding invoices and viewing/uploading radiographic images—are **denied by default** pending formal clinic governance approval (Decision D-05). Technical resolution G0-05 ensures fail-closed runtime safety, but operational authorization remains strictly pending clinic owner confirmation.
6. **Branch Context Isolation:**  
   Staff and dentists assigned to Branch A cannot access patients assigned exclusively to Branch B. Cross-branch access is strictly denied unless the caller holds an active membership in the target branch or an authorized organization administrator bypass.
7. **Immediate Cache Eviction Across Model Lifecycles:**  
   Capability evaluations are cached for high-performance request pipelines. Invalidation hooks on `DentistProfile`, `TenantMembership`, `BranchMembership`, `PatientPortalDelegation`, and `TenantSubscription` trigger automatic eviction across all cache drivers on save or deletion.

---

## 5. Medical Data Classification & Privacy Notes

### 5.1 Sensitive Medical Data Classification (Allergies and Alerts)
The capability `clinical_records.read_limited` exposes allergy and medical alert summaries to front-desk staff.  
**Classification:** Under Philippine Republic Act 10173 (Data Privacy Act of 2012), allergies and medical alerts constitute **Sensitive Personal Information (SPI)** regarding an individual's health.
- **Justification for Reception Access:** Vital emergency and physical safety (e.g. latex allergy, local anesthetic contraindications, cardiovascular conditions).
- **Scope Restriction:** The resolver restricts `read_limited` to flag summaries only. Full clinical narratives, SOAP notes, diagnoses, and treatment histories remain strictly redacted from reception views.

### 5.2 Data Retention Policy Disclaimer
The 7-year retention rule configured in `DataRetentionService.php` is an **unconfirmed engineering design policy** derived during Gate 4 development.
- **Regulatory Discrepancy:** While commercial tax/audit statutes in the Philippines (NIRC) recognize 5-10 year record retention, Department of Health (DOH) guidelines and the Professional Regulation Commission (PRC) Board of Dentistry typically recommend retaining primary dental clinical records for a minimum of **10 years** from last patient encounter (or until the age of majority plus prescriptive period for minors).
- **Current Legal Status:** The 7-year setting is marked as **Unconfirmed Policy Pending Legal and Clinic Governance Confirmation**. It must not be treated as a confirmed statutory standard until formal legal counsel sign-off is completed.
