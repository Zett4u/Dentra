# WS1-019 — Doctor Security, Credential Governance & Clinical Signing Gates

**Workstream:** WS1 — DENTRA V2  
**Milestone:** `WS1-019 — Role 3: Doctor Command Center & Clinical Workspace`  
**Verified Commits:** `1061309`, `6a4c17e`, `0445096` (Staging Runtime: `e322d05b`)  
**Date:** `2026-11-15`

---

## 1. Security Remediation During Staging Acceptance (Scenario H)

During Gate 13 live staging Playwright acceptance on commit `cbd38fa3`, Scenario H detected that a non-practitioner Clinic Owner (`org_owner` with no `DentistProfile`) received `HTTP 200` when requesting `GET /app/clinical/encounters/{visit}`, because `InitializeClinicalEncounterAction::execute()` only enforced non-admin branch isolation and `doctor` credential standing without checking whether the caller was a licensed clinician.

**Fix Implemented (`0445096` in `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php` lines 56–71):**
- Enforced explicit clinician authorization before `ClinicalNote::firstOrCreate`:
  - Only an authenticated caller holding active role `doctor`, OR an `org_owner` / `admin` / `branch_admin` who **also** holds a verified `DentistProfile` in the active tenant, may access the clinical encounter workspace.
  - Non-practitioner `org_owner` / `admin` / `branch_admin`, receptionist `staff`, `patient`, and `system` receive `AccessDeniedHttpException` (`403 UNAUTHORIZED_CLINICAL_WORKSPACE_ACCESS`).
  - Preserved `DOCTOR_CREDENTIALS_REVOKED` (`403`) when an unverified or revoked `doctor` attempts to open a non-completed encounter, while preserving historical completed encounter access for revoked practitioners.

---

## 2. Verified Access Control & Immutability Matrix

| Gate / Vector | Verification Source | Result |
|---|---|---|
| **Non-Practitioner Owner -> `/app/dcc`** | Staging Scenario H + `Role3DoctorDccAndClinicalSecurityTest` | `403` (`assertDccAuthorized` via `CapabilityResolverService` excluding `org_owner` bypass from `CLINICAL_CAPABILITIES`) |
| **Non-Practitioner Owner -> `/app/clinical/encounters/{visit}`** | Staging Scenario H (`ownerClinical: 403`) + `Role3DoctorDccAndClinicalSecurityTest` (`0445096`) | `403` (`UNAUTHORIZED_CLINICAL_WORKSPACE_ACCESS`) |
| **Receptionist `staff` -> `/app/dcc` & `/app/clinical/encounters/{visit}`** | Staging Scenario H (`staffDcc: 403`, `staffClinical: 403`) + `Role3DoctorDccAndClinicalSecurityTest` | `403` |
| **Patient `patient` -> `/app/dcc/summary` & `/app/clinical/encounters/{visit}`** | `Role3DoctorDccAndClinicalSecurityTest` (`0445096`) | `403` |
| **Unverified / Revoked `doctor` -> DCC, queue call, open encounter, writes** | `Role3DoctorDccAndClinicalSecurityTest` (`0445096`) | `403` (`DOCTOR_CREDENTIALS_REVOKED` / `UNAUTHORIZED_DCC_ACCESS`) |
| **Horizontal Queue Lookup (`GET /app/dcc/summary?doctor_id=999999`)** | Staging Scenario H (`horizontalDccStatus: 403`) + `Role3DoctorDccAndClinicalSecurityTest` | `403` (`resolveTargetDentist`: non-supervising doctor cannot inspect another doctor's queue) |
| **Cross-Tenant / Cross-Branch Isolation** | `Role3DoctorDccAndClinicalSecurityTest`, `ClinicalWorkspaceTest`, `Slice4ClinicalWorkspaceParityTest` | Cross-tenant visit lookup -> `404`; cross-branch access without membership -> `403` |
| **Plan / Subscription State Gates** | `Role3DoctorDccAndClinicalSecurityTest`, `Slice4ClinicalWorkspaceParityTest` | `clinic-starter` (missing `emr`) & `EXPIRED` read-only state block DCC/clinical mutations (`403`) |
| **SOAP Sign & Lock + Post-Lock Amendment Only** | Staging Scenario F + `ClinicalWorkspaceTest` + `Role3DoctorDccAndClinicalSecurityTest` | Signed note blocks `/notes` (`422`), allows auditable `/amendments` (`200`) |
| **Post-Completion Clinical Lock** | Staging Scenario G + `VisitCompletionTest` + `Role3DoctorDccAndClinicalSecurityTest` | Completed encounter blocks post-completion odontogram mutation (`422`) |
| **Attachment MIME & Sniffing Hardening** | Staging Scenario E + `ClinicalAttachmentController` | Spoofed `.exe` rejected (`422`), PNG streamed with `X-Content-Type-Options: nosniff` (`200`) |

---

## 3. Clinical Attachment Controller Consistency Observation

During the security review of Scenario H, `ClinicalAttachmentController::show()` (lines 169–170) was observed to allow `org_owner` / `admin` alongside `doctor` for viewing uploaded clinical attachment images when matching tenant and branch. That behavior was left untouched in Role 3 per approved Plan A scope (no existing PHPUnit tests needed changes for attachment reads, and non-owner `staff` receives `403` as verified in `Slice7LegacySqlMigrationParityTest`).
