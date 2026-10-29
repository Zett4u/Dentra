# DENTRA V2 — Role and Capability Matrix (Stage 1 / S1-03.2 Security Hardened & Closure Verified)

**Last Updated:** 2026-10-29 (Post-S1-03.2 Final Security Closure & Integration Readiness)  
**Status:** Security Hardened & Merge-Ready in `feature/s1-03-clinic-capabilities`  
**Security Suite:** `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` (34 tests, 232 assertions; progressed from S1-03: 14 tests -> S1-03.1: 31 tests / 208 assertions -> S1-03.2: 34 tests / 232 assertions)  
**Full Regression:** 210 tests, 963 assertions (100% passing on MySQL 8.4; progressed from S1-03: 190 tests / 846 assertions -> S1-03.1: 207 tests / 939 assertions -> S1-03.2: 210 tests / 963 assertions)  
**Composer Security Audit:** 0 advisories (`CVE-2026-45070` remediated via `symfony/mime` `v7.4.19 -> v7.4.22` on Laravel `12.70.2`)  

---

## 1. Architectural Layers

The DENTRA V2 authorization engine enforces defense-in-depth across six explicit, non-interchangeable layers:

| Layer | Question it answers | Authority / Store | Granted by | Invariant / Never derived from |
|---|---|---|---|---|
| **L1 Central Identity** | Who is this staff person centrally? | Xoftware X OIDC; `external_identities(issuer, subject)` | Xoftware central IdP | Never grants tenant access, clinical standing, or patient portal login |
| **L2 Tenant Standing** | Does this person belong to this clinic tenant? | DENTRA `TenantMembership` (`org_owner`, `admin`, `doctor`, `staff`, `patient`) | Clinic Owner / Admin invitation | Never derived from OIDC claims, email domain matches, or SaaS tier |
| **L3 Branch Scope** | Which clinic branches may they practice/work in? | DENTRA `BranchMembership` | Clinic Admin / Branch assignment | Never inferred from tenant membership alone; org admin bypass is strictly blocked for confidential clinical capabilities |
| **L4 Practice Profile** | What professional capabilities are certified? | Local Practice Profile (`DentistProfile`) | Authorized Clinic Credentialing Decision (`org_owner` / `admin`) | Never inferred from role string alone; requires `verified` + `active` status, non-empty `license_number`, non-null `verified_at` & `verified_by_user_id` (`!= user_id`), null `revoked_at`, and future/null `expires_at` |
| **L5 Portal Identity** | Who is authenticating on the patient portal? | DENTRA local patient account (`users.role = 'patient'` + `patients`) | Patient invitation / verification | Completely segregated from staff SSO (`PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO`) and staff roles |
| **L6 Resource & Delegation** | May this actor access **this specific** record? | Policy evaluation: tenant + branch assignment + care relationship + active scoped delegation | Care relationship / Guardian delegation (`read_profile` / `full_portal`) | Never granted by role label alone; requires tenant + branch assignment match |

Platform / System Administration exists exclusively in an external operator plane (`users.role = 'system'`), completely outside L2–L6. Platform administrators are strictly denied default access to patient clinical files, notes, odontograms, radiographs, or demographic registries.

---

## 2. Layered Persona Definitions

| Persona | L1 Identity | L2 Tenant Standing | L3 Branch Scope | L4 Practice Profile | L5 Portal Standing | Operational Scope & Guardrails |
|---|---|---|---|---|---|---|
| **Platform System Admin** | Central ops | None (operator plane) | None | None | None | Infrastructure, migrations, backups. Strictly denied clinical and patient records, and barred from verifying dentist credentials. |
| **Clinic Owner / Admin** | Central staff | `org_owner` / `admin` | Tenant-wide operational bypass | Admin profile | None | Practice config, staff invites, dentist credential verification, branch management, billing adjustments. **Zero default access to clinical records, notes, odontograms, or X-rays; branch bypass is strictly blocked on clinical media.** |
| **Dentist** | Central staff | `doctor` | Explicit branch membership | `DentistProfile` (`verified`, `active`, unexpired) | None | Clinical capabilities (notes, odontograms, X-rays, treatment plans, visits) strictly within assigned branch(es). Cannot self-verify credentials. |
| **Reception / Billing** | Central staff | `staff` | Explicit branch membership | Staff profile | None | Patient intake, appointments, queue, cashiering, limited clinical safety alerts within assigned branch(es). **Unassigned staff denied patient access. Voiding invoices and X-rays denied by default.** |
| **Patient / Guardian** | Local portal only | `patient` | Assigned primary/secondary | None | Self / Scoped Guardian delegation | Self-access to own profile and released records; guardian access strictly bounded by active, unexpired `read_profile` / `full_portal` delegation. |

---

## 3. Detailed Role & Capability Matrix

### Distinct Status Definitions
- **IMPLEMENTED:** Authorization rule exists in `CapabilityResolverService` / Policy code, but lacks dedicated test execution or live workflow endpoint.
- **UNIT/INTEGRATION TESTED:** Authorization rule exists in code and has executed automated PHPUnit unit/integration tests under the MySQL 8.4 harness. *(Note: Where the underlying clinical or operational UI/controller workflow belongs to a future sprint such as S1-06+, the **Workflow Status** column explicitly records `PROPOSED` so future clinical workflows are never misrepresented as fully implemented.)*
- **END-TO-END VERIFIED:** Live HTTP endpoint, middleware (`auth:sanctum`, `tenant.context`, `branch.context`), and authorization workflow have been executed and verified end-to-end.
- **PROPOSED:** Architectural capability specification for a future stage/sprint; workflow is not yet implemented in runtime controllers/UI.
- **CLINIC APPROVAL PENDING:** Technical fail-closed guard (`G0-05`) is implemented and tested in code, but operational policy activation awaits formal clinic governance decision (`D-05` remains **OPEN**).
- **BLOCKED:** Activation of capability or workflow is blocked pending clinic credentialing SOP, governance approval (`D-05`), or downstream sprint implementation.

| Capability Name | Auth Rule Status | Workflow / Endpoint Status | Platform Admin | Clinic Admin / Owner | Verified Dentist | Reception / Billing Staff | Patient / Guardian | Enforcement & Invariant Rules |
|---|---|---|---|---|---|---|---|---|
| `users.manage` | **END-TO-END VERIFIED** | **END-TO-END VERIFIED** (`/api/navigation`) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Clinic admin operational control. |
| `branches.manage` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Branch CRUD UI) | Denied (X) | Owner only (A) | Denied (X) | Denied (X) | Denied (X) | Reserved strictly for `org_owner`. |
| `settings.manage` | **END-TO-END VERIFIED** | **END-TO-END VERIFIED** (`/api/navigation`) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Clinic operational settings. |
| `services.manage` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Catalog workflow) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Practice procedure fee and service catalog. |
| `patients.list` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (S1-06 Patient Registry) | Denied (X) | Allowed (A) | Branch only | Branch only | Denied (X) | Blocked when subscription is EXPIRED or staff is unassigned. |
| `patients.view` | **END-TO-END VERIFIED** | **PROPOSED** (S1-06 Patient Profile UI; nav verified) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Own record only | Cross-branch & unassigned staff blocked even if `BranchContext` is null. |
| `patients.create` | **END-TO-END VERIFIED** | **PROPOSED** (S1-06 Intake workflow; nav verified) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Denied (X) | Operational intake. Blocked in EXPIRED state or on cache outage. |
| `patients.edit` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (S1-06 Profile edit workflow) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Own record only | Patient may edit own demographics; guardian delegation cannot edit. |
| `patients.archive` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (S1-06 Archive workflow) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Soft-delete gated by `DataRetentionService` (see Section 5.2). |
| `patients.restore` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (S1-06 Restore workflow) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Restoration of archived patient charts. |
| `patients.link_user` | **IMPLEMENTED** | **PROPOSED** (Portal linking endpoint) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Rule exists in `CapabilityResolverService`; workflow proposed. |
| `patients.unlink_user` | **UNIT/INTEGRATION TESTED** | **UNIT/INTEGRATION TESTED** (`PatientPortalService`) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Atomically unlinks user, revokes delegations, and evicts caches. |
| `households.view` | **IMPLEMENTED** | **PROPOSED** (Household workflow) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Own household | Rule exists in `CapabilityResolverService`; workflow proposed. |
| `households.manage` | **IMPLEMENTED** | **PROPOSED** (Household workflow) | Denied (X) | Allowed (A) | Denied (X) | Assigned Branch | Denied (X) | Rule exists in `CapabilityResolverService`; workflow proposed. |
| `portal_delegations.grant` | **IMPLEMENTED** | **PROPOSED** (Delegation management UI) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Rule exists in `CapabilityResolverService`; workflow proposed. |
| `portal_delegations.revoke` | **IMPLEMENTED** | **PROPOSED** (Delegation management UI) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Rule exists in `CapabilityResolverService`; workflow proposed. |
| `clinical_records.read` | **END-TO-END VERIFIED** | **END-TO-END VERIFIED** (`/api/documents/download`, `/api/navigation`) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | **Requires verified, unexpired `DentistProfile` + branch match.** Org admin bypass blocked. |
| `clinical_records.write` | **END-TO-END VERIFIED** | **PROPOSED** (Clinical charting workflow; nav verified) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Requires verified `DentistProfile`. Fails closed in EXPIRED state or cache outage. |
| `clinical_records.read_limited` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (S1-06 Medical Alert Summary) | Denied (X) | Denied (X) | Allowed (A) | Assigned Branch | Denied (X) | **RA 10173 SPI:** Limited strictly to emergency safety alerts/allergies. Narratives redacted. |
| `clinical_records.read_own` | **END-TO-END VERIFIED** | **END-TO-END VERIFIED** (`/api/documents/download`) | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Released clinical documents viewable by authenticated patient (`user_id` match). |
| `clinical_notes.read` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (SOAP Notes workflow) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Auth rule tested; SOAP notes clinical workflow is **PROPOSED** (not yet implemented). |
| `clinical_notes.write` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (SOAP Notes workflow) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Auth rule tested; SOAP notes clinical workflow is **PROPOSED** (not yet implemented). |
| `odontogram.read` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Odontogram workflow not implemented) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Policy & resolver rule tested; Odontogram charting workflow is **PROPOSED**. |
| `odontogram.write` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Odontogram workflow not implemented) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Policy & resolver rule tested; Odontogram charting workflow is **PROPOSED**. |
| `xrays.view` | **END-TO-END VERIFIED** (Dentist) / **CLINIC APPROVAL PENDING** (Staff) | **END-TO-END VERIFIED** (`/api/documents/download`) / **BLOCKED** (Staff D-05) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied [P/B]** | Denied (X) | Verified on `/api/documents/download`. **Reception access BLOCKED pending D-05.** |
| `xrays.upload` | **UNIT/INTEGRATION TESTED** (Dentist) / **CLINIC APPROVAL PENDING** (Staff) | **PROPOSED** (Radiograph upload UI) / **BLOCKED** (Staff D-05) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied [P/B]** | Denied (X) | Policy tested. **Reception upload BLOCKED pending D-05.** |
| `treatment_plans.create` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Treatment Plan workflow not implemented) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Auth rule tested; Treatment Plan clinical workflow is **PROPOSED**. |
| `treatment_plans.approve` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Treatment Plan workflow not implemented) | **Denied (X)** | **Denied (X)** | **Allowed (A)** | **Denied (X)** | Denied (X) | Auth rule tested; Treatment Plan clinical workflow is **PROPOSED**. |
| `visits.open` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Treatment Visit workflow not implemented) | Denied (X) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Auth rule tested; Treatment Visit encounter workflow is **PROPOSED**. |
| `visits.complete` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Treatment Visit workflow not implemented) | Denied (X) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Auth rule tested; Treatment Visit encounter workflow is **PROPOSED**. |
| `appointments.create` | **END-TO-END VERIFIED** | **PROPOSED** (Scheduling workflow; nav verified) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Denied (X) | Auth rule tested; appointment booking workflow is **PROPOSED**. |
| `appointments.view_own` | **IMPLEMENTED** | **PROPOSED** (Portal appointments workflow) | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Rule exists in `CapabilityResolverService`; workflow is **PROPOSED**. |
| `appointments.create_portal` | **IMPLEMENTED** | **PROPOSED** (Portal appointments workflow) | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Rule exists in `CapabilityResolverService`; workflow is **PROPOSED**. |
| `queue.view` | **END-TO-END VERIFIED** | **PROPOSED** (Queue board workflow; nav verified) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Denied (X) | Auth rule tested; waiting room queue workflow is **PROPOSED**. |
| `queue.manage` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Queue board workflow) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Denied (X) | Auth rule tested; waiting room queue workflow is **PROPOSED**. |
| `billing.view` | **END-TO-END VERIFIED** | **PROPOSED** (Billing ledger workflow; nav verified) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Denied (X) | Auth rule tested; billing & invoice workflow is **PROPOSED**. |
| `billing.write` | **END-TO-END VERIFIED** | **PROPOSED** (Billing ledger workflow; nav verified) | Denied (X) | Allowed (A) | Denied (X) | Assigned Branch | Denied (X) | Auth rule tested; billing & invoice workflow is **PROPOSED**. |
| `billing.process_payment` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Cashiering workflow not implemented) | Denied (X) | Allowed (A) | Denied (X) | Assigned Branch | Denied (X) | Auth rule tested; payment processing workflow is **PROPOSED**. |
| `billing.void_invoice` | **UNIT/INTEGRATION TESTED** (Admin) / **CLINIC APPROVAL PENDING** (Staff) | **PROPOSED** (Invoice voiding workflow) / **BLOCKED** (Staff D-05) | **Denied (X)** | **Allowed (A)** | **Denied (X)** | **Denied [P/B]** | Denied (X) | **Reception invoice voiding BLOCKED pending clinic governance decision (D-05).** |
| `data.export` | **END-TO-END VERIFIED** | **END-TO-END VERIFIED** (`POST /api/exports`, `GET /api/exports/{export}/download`) | Denied (X) | Allowed (A) | Denied (X) | Denied (X) | Denied (X) | Guaranteed available to `admin`/`org_owner` even in EXPIRED subscription state. |
| `reports.view` | **END-TO-END VERIFIED** | **PROPOSED** (Reporting UI; nav verified) | Denied (X) | Allowed (A) | Assigned Branch | Assigned Branch | Denied (X) | Aggregate operational reporting. |
| `patient_portal.delegated_view` | **UNIT/INTEGRATION TESTED** | **PROPOSED** (Portal dependent view UI) | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Scoped Guardian (`read_profile`) | Requires active, unexpired delegation with `read_profile` or `full_portal` scope. |
| `smile_studio.submit` | **PROPOSED** | **PROPOSED** (Stage 1 M5) | Denied (X) | Denied (X) | Denied (X) | Denied (X) | Own record only | Not implemented; proposed for Stage 1 M5. |
| `smile_studio.review` | **PROPOSED** | **PROPOSED** (Stage 1 M5) | Denied (X) | Denied (X) | Assigned dentist | Denied [P/B] | Denied (X) | Not implemented; proposed for Stage 1 M5. |

---

## 4. Governance Separation: Technical Resolution (G0-05) vs. Clinic Governance Decision (D-05)

| Governance Item | Technical Status (`G0-05`) | Clinic Governance Status (`D-05`) | Operational Effect |
|---|---|---|---|
| **Reception Radiograph Viewing & Uploading** (`xrays.view`, `xrays.upload`) | **RESOLVED (Fail-Closed):** Strictly excluded from `staff` in `CapabilityResolverService` and enforced on `/api/documents/download`. | **OPEN (`CLINIC APPROVAL PENDING` / `BLOCKED`):** Awaiting formal written determination by the Clinic Medical Director / Owner on whether front-desk staff may upload or preview panoramic/periapical radiographs. | **BLOCKED for `staff`** until `D-05` is formally recorded and signed off. |
| **Reception Invoice Voiding** (`billing.void_invoice`) | **RESOLVED (Fail-Closed):** Restricted strictly to `admin` and `org_owner` in `CapabilityResolverService`. | **OPEN (`CLINIC APPROVAL PENDING` / `BLOCKED`):** Awaiting clinic owner financial control sign-off on whether senior cashiers may void issued invoices or must request admin override. | **BLOCKED for `staff`** until `D-05` is formally recorded and signed off. |
| **Dentist Professional Licensure Verification SOP** (`DentistProfile::verify`) | **RESOLVED (Technical Guard):** Self-verification, staff verification, platform-admin verification, cross-tenant verification, expired credentials, and direct model/mass-assignment tampering are blocked in code. | **OPEN (`CLINIC APPROVAL PENDING`):** DENTRA V2 does **not** perform external automated PRC licensure lookup. Clinic owners must establish and approve the manual credentialing SOP (inspecting physical PRC ID, Certificate of Registration, and expiration date) prior to production use. | Unverified, suspended, revoked, or expired `DentistProfile` records remain **BLOCKED** from all 12 `CLINICAL_CAPABILITIES`. |

---

## 5. Privacy, Statutory Context, and Legal Disclaimers

### 5.1 Sensitive Personal Information (SPI) Classification of Allergies and Medical Alerts
The capability `clinical_records.read_limited` permits assigned branch reception/staff to view emergency medical alerts and allergy flags for operational safety during intake and check-in.
- **Primary Statutory Context (Philippine RA 10173):** Under Section 3(l)(2) of Republic Act No. 10173 (*Data Privacy Act of 2012*) and its Implementing Rules and Regulations (IRR), any information about an individual's health, medical history, drug allergies, or physical condition is **Sensitive Personal Information (SPI)**.
- **Non-Downgrade Invariant:** Operational necessity for front-desk patient safety (e.g., preventing anaphylaxis or contraindicated scheduling) **never downgrades allergies or medical alerts to non-sensitive data**. They remain SPI subject to strict access logging, encryption at rest, need-to-know branch scoping, and redaction of full clinical SOAP notes, diagnoses, odontograms, and treatment histories.

### 5.2 Provenance and Qualification of the 7-Year Retention Rule
- **Code Provenance:** The 7-year (`2,557` days) retention period is hardcoded in [`DataRetentionService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Privacy/Services/DataRetentionService.php#L13-L19) (`'clinical_records' => 2557`), introduced as an engineering design parameter during Gate 4 privacy scaffolding.
- **Unconfirmed Policy Status:** The statutory basis for a 7-year clinical retention period has **not** been confirmed by Philippine legal counsel. Under Philippine Department of Health (DOH) medical record standards, the Professional Regulation Commission (PRC) Board of Dentistry (*Republic Act No. 9484 — The Philippine Dental Act of 2007*), and Civil Code prescriptive periods for written contracts/medical malpractice (10 years under Article 1144), dental clinical records are frequently required to be retained for **at least 10 years** from the last encounter (or longer for minor patients).
- **Classification:** The 7-year value in `DataRetentionService` is formally recorded as an **Unconfirmed Engineering Policy Pending Legal and Clinic Governance Confirmation**, and must **not** be represented as a guaranteed statutory compliance rule.

### 5.3 Regulatory Scope & Legacy-Data Exposure Assessment
- **Primary Jurisdiction:** Republic Act No. 10173 (Philippine Data Privacy Act of 2012), NPC Circulars, DOH regulations, and PRC Board of Dentistry rules govern local clinic operations.
- **International Standards as Engineering References Only:** References to HIPAA Security/Privacy Rules and ISO/IEC 27001 / ISO/IEC 27701 throughout DENTRA V2 documentation serve strictly as **engineering design references** for defense-in-depth controls. They do **not** constitute legal certification, third-party attestation, or mandatory Philippine statutory compliance. Passing automated PHPUnit authorization tests verifies technical control behavior only and does **not** by itself certify legal compliance.
- **Legacy-Data Exposure Assessment Remains OPEN:** The prior assessment regarding historical unencrypted or local SQL/SQLite data exposure in Legacy V1 and pre-sanitized workspace backups remains **OPEN** pending formal review and disposition by the clinic Data Protection Officer (DPO) and system owner.
