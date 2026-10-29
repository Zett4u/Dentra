# DENTRA V2 — S1-03 Controlled Merge, Post-Merge Verification and Legacy-First Handoff: Security and Privacy

**Phase Document ID:** `PHASE-S1-03-MERGE-SECURITY-AND-PRIVACY`  
**Date:** 2026-10-29  
**Author:** Application Security Reviewer, DevSecOps Lead, Clinical Privacy Engineering Reviewer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Merged Branch:** `sprint0/audit-and-foundation` (`6339dd8`)  

---

## 1. Pre-Merge & Post-Merge Cryptographic Key Preservation (Section 5)

- **Zero Automatic Key Rotation Executed:**
  - `APP_KEY`
  - `PATIENT_EMAIL_ENC_KEY_V1` & `PATIENT_EMAIL_LOOKUP_KEY_V1`
  - `PATIENT_PHONE_ENC_KEY_V1` & `PATIENT_PHONE_LOOKUP_KEY_V1`
  - `PATIENT_EMERGENCY_PHONE_ENC_KEY_V1`
- **Rationale:** Rotating envelope encryption keys (`AES-256-GCM`) or blind-index keys (`HMAC-SHA256`) without a coordinated re-encryption and re-indexing migration would render existing encrypted patient ciphertexts undecryptable and break deterministic email/phone duplicate and search lookups (`email_lookup_hmac`, `phone_lookup_hmac`).
- **Future Key Rotation Requirement:** Any future rotation of `PATIENT_*_KEY_V1` prior to staging/production release must use versioned key identifiers (`_V2` alongside `_V1` in `CryptoService`) with a transactional batch re-encryption and HMAC re-computation job verified by rollback tests.

---

## 2. Historical Backup Archive Containment & Forensic Preservation

- All `.gemini` brain and `scratch/` directories containing historical `.tgz` and `.bundle` archives remain restricted to **`0700` (`drwx------`)**, and all archive files remain restricted to **`0600` (`-rw-------`)**.
- **No automatic `shred` or deletion was performed**, preserving all forensic evidence and recovery checkpoints until the owner issues explicit deletion instructions.
- Pre-merge diff audit (`git diff --name-only 4e2770f..8b692ad`) confirmed **zero** `.env`, `.sql`, `.sqlite`, `.tgz`, or `.bundle` files were committed to `sprint0/audit-and-foundation`.

---

## 3. RA 10173 Privacy Guardrails for S1-06 Patient Registry Handoff

1. **Envelope Encryption & Blind Indexing Mandatory:**
   - Legacy V1 stored plaintext `email` and `phone` in the `users` table and searched them via `LIKE '%...%'` (`ajax_get_patients.php`).
   - In DENTRA V2 S1-06, `email`, `phone`, and `emergency_contact_phone` **must** pass exclusively through [`PatientCryptoService`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/PatientCryptoService.php) and [`PhoneNormalizationService`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/PhoneNormalizationService.php), storing only `AES-256-GCM` JSON envelopes in `*_ciphertext` and `HMAC-SHA256` digests in `email_lookup_hmac` and `phone_lookup_hmac`.
2. **Sensitive Personal Information (SPI) Handling (RA 10173 Sec. 3(l)(2)):**
   - Medical alerts and allergy flags surfaced under `clinical_records.read_limited` remain **Sensitive Personal Information (SPI)** under the Philippine Data Privacy Act of 2012 (RA 10173).
   - Full clinical SOAP notes, odontograms, diagnoses, and radiographs remain strictly restricted to verified dentists (`clinical_records.read` / `xrays.view`) in the patient's assigned branch.
3. **Zero Real Patient Data in Tests:**
   - All S1-03 and upcoming S1-06 tests use 100% synthetic test fixtures against disposable MySQL 8.4 (`clinic_v2_testing` / `dentra_tester`). Zero rows or SQL dumps from Legacy V1 were read or imported.
