# WS1-021 — Dominguez Clinic (`Tenant #27`) Migration Preparation & Duplicate Email Policy

**Decision Status:** **`NO-GO` — PREPARATION ONLY (STAGING `Tenant #27` UNTOUCHED)**  
**Reference Records:** `CR-2026-12-16-01`, `CR-2026-12-08-02`, WS3 `DOMINGUEZ-MIGRATION-GO-NO-GO-REPORT.md` (`89eef47`)

---

## 1. Authoritative Inventory & Hard Boundaries

- **Staging Tenant #27 Baseline (from `CR-2026-12-16-01`, read-only documented figures; never accessed or queried during `WS1-021`):**
  - Target Organization: `Dominguez Dental Aesthetic` (`Branch #29`, `xoftware_org_id = b5b27bf3-4f10-4516-8127-145eb6056fb3`)
  - Reported Source Inventory (`2026-12-17`): `241` patients (`201` legacy + `40` `Dec 3–16`), including `4` duplicate `email_lookup_hmac` rows (`358, 359, 370, 371`), `288` appointments, `139` invoices (`101+35` finalized + `1+2` void `192/193`), `115` clinical notes, `881` `security_audit_events`, and `1` clinical attachment (`visit_attachments id=12`, `image/jpeg`).
- **Prohibited Actions Observed During `WS1-021`:** Zero reads, exports, copies, synthetic edits, or writes were executed against `dentra_staging` `Tenant #27` or production `dentra_prod`.

---

## 2. Explicit Non-Auto-Merge Resolution Strategy for Duplicate `email_lookup_hmac` Rows

Schema migration `2026_12_05_000001_add_birth_year_occupation_and_shared_contacts_to_patients_table.php` replaced the old unique index (`uq_patients_tenant_email_hmac`) with non-unique `idx_patients_tenant_email_hmac` specifically so **shared family/guardian emails** across distinct patient charts (`parents`/`dependents`) remain legal without breaking chart isolation (`patient.id`, `chart_number`, clinical notes, ledgers, invoices).

**Migration Rule (Non-Destructive & Deterministic):**
1. **No Auto-Merge / No Deletion:** `DentraStagingToProductionMigrationService` MUST NEVER merge, deduplicate, drop, or reassign clinical visits/invoices across patients sharing `email_lookup_hmac`. Every distinct `patient.id` and immutable `chart_number` transfers 1:1.
2. **Consistent Re-Keying Across Shared Groups:** `DentraStagingToProductionMigrationService` decrypts `email_ciphertext` using `MIGRATION_SOURCE_PATIENT_EMAIL_ENC_KEY_V1`, re-encrypts independently using `MIGRATION_DEST_PATIENT_EMAIL_ENC_KEY_V1`, and recomputes `email_lookup_hmac` using `MIGRATION_DEST_PATIENT_EMAIL_LOOKUP_KEY_V1` identically for every row sharing a normalized lowercase email, preserving searchability while rotating keys.
3. **Diagnostic Preflight Visibility:** `DentraMigrationIntegrityInspector::detectCollisions()` reports `patient_shared_email_hmac_groups` and `patient_shared_email_hmac_rows` non-destructively so operators can confirm post-migration shared group counts match pre-migration baseline (`2` shared emails / `4` rows -> `4` preserved patients in synthetic tests) and review explicit owner chart sign-off prior to cutover.
4. **Manual Clinic Sign-Off Before Cutover:** Before live Scope A cutover, Dominguez clinic staff/owner confirm on staging UI whether `358/359/370/371` are intentional family shared-contact charts (migrate as distinct records) or clerical duplicates (resolved manually by authorized clinic staff *before* cutover dump, never by automated migration scripts).

---

## 3. Schema, Attachment Scan & 11-Key Transformation Verification

| Component | Transformation & Guardrails Verified on Synthetic Fixtures |
| :--- | :--- |
| **Schema Coverage** | `86` known tables (`69` persistent + `16` ephemeral + `1` `migrations` system table) verified by `DentraMigrationIntegrityInspector::assertKnownSchema()` after `WS1-021` migrations |
| **11 Cryptographic Keys** | `APP_KEY`, `EMAIL_{ENC,LOOKUP}_KEY_V1`, `PHONE_{ENC,LOOKUP}_KEY_V1`, `PATIENT_{EMAIL,PHONE}_{ENC,LOOKUP}_KEY_V1`, `PATIENT_EMERGENCY_PHONE_ENC_KEY_V1`, `CLINICAL_ENC_KEY_V1` enforced distinct (`src != dst`) without fallback |
| **Clinical Attachments (`visit_attachments`)** | `verifyVisitAttachmentsOnDisk()` now checks private path containment + file existence + `scan_status === 'clean'` + `SHA-256` hash parity. Pre-cutover, staging `visit_attachments id=12` MUST pass ClamAV scan (`clinical-attachments:rescan`) and record `scan_status = 'clean'` |
| **Audit Events (`security_audit_events`)** | Destination DB carries `BEFORE UPDATE` / `BEFORE DELETE` triggers (`SQLSTATE '45000'`); historical events append during cutover and cannot be altered post-import |

---

## 4. Synthetic Fixture Rehearsal Verification

Executed strictly on synthetic ephemeral data inside `clinic_v2_phpunit_test` (zero staging or real patient data):
- `DominguezPreMigrationPreparationTest::test_schema_inspector_preserves_86_tables_and_detects_shared_email_hmacs_without_auto_merge`: verified `86` tables, `2` shared-email groups / `4` distinct preserved patient rows, `0` illegal collisions.
- `DominguezPreMigrationPreparationTest::test_staging_to_prod_attachment_verification_rejects_unscanned_attachments_and_passes_clean_sha256`: verified `clean` + matching SHA-256 passes `verifyVisitAttachmentsOnDisk()`, while `scan_error`/`pending` fails closed (`RuntimeException`).
- `DentraFullMigrationEngineeringTest` + `DentraStagingToProductionMigrationTest`: `25/25` migration tests (`269` assertions) passed.
