# S1-06.3 — Security and Privacy Impact Assessment

## 1. Regulatory Context

This assessment evaluates DENTRA V2 S1-06.3 against:
- **Republic Act No. 10173** (Philippine Data Privacy Act of 2012 / NPC Circulars)
- **OWASP Application Security Verification Standard (ASVS 5.0 Level 2)**
- **ISO/IEC 27001:2022 Control A.8.15** (Logging and Monitoring)

---

## 2. Threat Modeling and Control Validation

### 2.1 Broken Object-Level Authorization (BOLA / IDOR)
- **Risk:** Malicious actor modifies route parameter `PATCH /app/patients/{patient_id}` to alter records belonging to another tenant or branch.
- **Controls Implemented:**
  1. `UpdatePatientRequest::authorize()` resolves the target record using `TenantContext::id()`.
  2. If the patient belongs to another tenant, the request aborts with **HTTP 404 Not Found**, preventing tenant enumeration and existence leaks.
  3. If the actor is a staff member restricted to specific branches, the request checks `primaryBranchAssignment`. If the patient is assigned outside the actor's branches, the request fails with **HTTP 403 Forbidden**.
  4. Non-staff roles (`patient`, `guardian`) attempting to access the staff edit endpoint are rejected with **HTTP 403 Forbidden**.

### 2.2 Mass Assignment & Parameter Tampering
- **Risk:** Client injects immutable attributes such as `tenant_id`, `chart_number`, `user_id`, or `status` to escalate privileges or bypass governance.
- **Controls Implemented:**
  1. Strict allowlist enforced in `UpdatePatientRequest::rules()`.
  2. Explicit guard in `UpdatePatientRequest::withValidator()`:
     ```php
     if ($this->hasAny(['id', 'tenant_id', 'chart_number', 'user_id', 'status'])) {
         $validator->errors()->add('immutable_fields', 'Modification of immutable patient identifiers is strictly prohibited.');
     }
     ```
  3. Prohibited fields are rejected with HTTP 422 before reaching the domain action.

### 2.3 Optimistic Concurrency & Lost Update Prevention
- **Risk:** Two receptionists concurrently edit the same patient record; the second write silently overwrites the first receptionist's changes.
- **Controls Implemented:**
  1. The client sends `updated_at` captured when the record was loaded.
  2. `UpdatePatientRequest` compares the client timestamp against `patient.updated_at`.
  3. If timestamps differ, the request aborts with **HTTP 409 Conflict** and payload `CONCURRENCY_CONFLICT`.
  4. The UI renders a dedicated alert banner informing the user of the concurrent modification and prompting a refresh.

### 2.4 Cryptographic Protection & Blind Index Minimization
- **Risk:** Sensitive PII (phone number, email address, emergency contact) exposed in plaintext in storage or query logs.
- **Controls Implemented:**
  1. Contact attributes are encrypted using **AES-256-GCM** with authenticated envelopes (`phone_encrypted`, `email_encrypted`, `emergency_contact_phone_encrypted`).
  2. Blind indexes (`phone_lookup_hmac`, `email_lookup_hmac`) use keyed HMAC-SHA256 (`PHONE_LOOKUP_KEY_V1`, `EMAIL_LOOKUP_KEY_V1`).
  3. `UpdatePatientAction` checks if values were actually modified before invoking encryption, avoiding unnecessary re-encryption overhead and ciphertext churn.

### 2.5 Cross-Branch Reconnaissance Prevention
- **Risk:** A receptionist performs duplicate detection on an arbitrary phone number to discover the names of VIP or sensitive patients in other clinic branches.
- **Controls Implemented:**
  1. `PatientDuplicateDetector` evaluates the actor's branch assignments.
  2. If a candidate duplicate is assigned to a branch the actor is not authorized to access, the response masks candidate identifiers:
     - `candidate_name` = `"[Confidential Patient - Branch Restricted]"`
     - `candidate_chart` = `"[Restricted]"`
  3. This ensures collision protection without revealing patient identities across clinic boundaries.

### 2.6 Tamper-Evident Security Audit Logging
- **Risk:** Unauthorized demographic updates go undetected or audit logs inadvertently expose plaintext PHI.
- **Controls Implemented:**
  1. Every successful update triggers `patient.updated` via `SecurityAuditService::logSecurityEvent`.
  2. Log payload includes `patient_id`, `chart_number`, and an array of modified field names (`updated_fields`). Plaintext values and ciphertext envelopes are strictly excluded.
  3. Duplicate override actions emit `patient.duplicate_override` recording the actor ID, candidate state hash, and sanitized override justification.

---

## 3. Data Flow Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Receptionist
    participant Browser as React 19 Frontend
    participant Gateway as Nginx / Laravel Router
    participant Request as UpdatePatientRequest
    participant Detector as PatientDuplicateDetector
    participant Action as UpdatePatientAction
    participant Crypto as PatientCryptoService
    participant DB as MySQL 8.4 (Encrypted Columns)
    participant Audit as SecurityAuditService

    Receptionist->>Browser: Enters updated phone & address
    Browser->>Gateway: PATCH /app/patients/{id} (JSON + CSRF)
    Gateway->>Request: Validate tenant, capability, allowlist, updated_at
    Request->>Detector: Check duplicate phone HMAC
    alt Soft Duplicate Detected
        Detector-->>Request: Candidate found
        Request-->>Browser: 422 POTENTIAL_DUPLICATE_PATIENT (Candidate Hash)
        Receptionist->>Browser: Reviews warning, checks override, provides reason
        Browser->>Gateway: PATCH /app/patients/{id} (with override & reason)
    end
    Request->>Action: Execute with validated data
    Action->>Crypto: Encrypt changed phone via AES-256-GCM + compute HMAC
    Crypto-->>Action: Ciphertext envelope + blind index
    Action->>DB: UPDATE patients SET ... (Atomic Transaction)
    Action->>Audit: logSecurityEvent('patient.updated', scrubbed metadata)
    Action-->>Browser: 200 OK + Fresh Decrypted Profile Record
    Browser-->>Receptionist: Displays success banner + refreshed directory
```
