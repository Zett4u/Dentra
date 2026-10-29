# S1-06.1 — Architecture Review, Quality Gate & S1-06.2 Handoff Specification

## 1. Gate Verdict: **PASS (READY FOR S1-06.2 IMPLEMENTATION)**

- **Branch:** `feature/s1-06-1-patient-registration` (branched from `sprint0/audit-and-foundation` at merge commit `82716a0`).
- **Feature Milestone:** First complete, real, end-to-end clinical operations transaction in DENTRA V2.
- **Test Baseline:**
  - PHPUnit: **`229` passing tests, `1077` assertions, `0` failures** in `41.67s` on disposable MySQL 8.4 + Redis 7 containers (up from `217` tests / `998` assertions).
  - Vitest: **`9` passing component tests, `0` failures** (up from `7` tests).
  - Playwright: **`2` passing end-to-end browser tests** against live containerized server with visual evidence capture ([`s1-06-1-registration-success.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-06-1-PATIENT-REGISTRATION/s1-06-1-registration-success.png)).
  - Security Audits: **`0` Composer advisories, `0` npm vulnerabilities**.
  - Laravel Pint: **`PASS` across all `8` modified PHP files**.
- **Data Invariant Verification:**
  - Strict AES-256-GCM contact encryption and deterministic HMAC-SHA256 blind indexing.
  - Fail-closed capability checking (`patients.create`).
  - Immutable tenant IDs and atomic chart number sequences.
  - Zero browser token storage in `localStorage` or `sessionStorage`.
  - Zero unencrypted patient data in global shared Inertia props.

---

## 2. Handoff Specification for S1-06.2: Patient Search, Directory Filtering & Profile Viewer

Ticket **S1-06.2** will build upon the encrypted patient database foundation established in S1-06.1.

### 2.1 Backend Scope for S1-06.2

1. **Deterministic Blind-Index Search Endpoint:**
   - Implement `GET /app/patients` (or API search endpoint) supporting:
     - Exact-match chart number search (`chart_number`).
     - Blind-index phone search (`phone_lookup_hmac = computePhoneHmac(query)`).
     - Blind-index email search (`email_lookup_hmac = computeEmailHmac(query)`).
     - Trigram / prefix search on name components within tenant boundary.
2. **Patient Detail Retrieval:**
   - Enforce `patients.view` capability check in `PatientPolicy::view()`.
   - Decrypt contact numbers and email on authorized view only (`PatientCryptoService::decryptPhone`, `decryptEmail`).
   - Emit `patient.viewed` security audit log with scrubbed PHI.

### 2.2 Frontend Scope for S1-06.2

1. **Connect Live Patient Directory Table:**
   - Replace the synthetic `SYNTHETIC_PATIENTS` array in `RegistryShell.tsx` with live paginated Inertia props (`patients`).
   - Implement real search debouncing submitting to `GET /app/patients-shell`.
2. **Live Patient Profile Quick-View Drawer:**
   - Display real decrypted demographics in the profile slide-over drawer when a row is clicked.
   - Continue strictly enforcing `clinical_records.read_limited` gating on chairside SPI allergy/medical alerts.
