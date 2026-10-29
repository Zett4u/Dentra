# S1-06.2 — Security & Privacy Architecture Audit

## 1. Threat Modeling & Boundary Enforcement

### 1.1 Tenant Isolation (ASVS 5.0 L2 / ISO 27001 A.8.15)
- All directory queries are strictly partitioned by `tenant_id` from the authoritative `TenantContext`:
  ```php
  Patient::withoutGlobalScopes()
      ->where('tenant_id', $tenantId)
      ->whereNull('deleted_at');
  ```
- Cross-tenant profile queries (`GET /app/patients/{id}`) evaluate `(int)$patient->tenant_id === (int)$tenantContext->getTenantId()`. If mismatched, the server aborts with **404 Not Found** (preventing ID enumeration / BOLA attacks).

### 1.2 Branch Isolation (Least Privilege)
- Staff and doctors are strictly confined to their active assigned branch (`PatientBranchAssignment` lookup).
- Cross-branch queries return empty lists or `403 Forbidden`.
- Org owners and clinic administrators can view across branches via explicit `is_org_admin_bypass` within their active tenant only.

### 1.3 Capability Gates
- Directory listing requires `patients.list`.
- Profile viewing requires `patients.view` (or active guardian delegation `patient_portal.delegated_view`).
- Roles without clinical exam clearance (`staff`, `receptionist`) cannot view unverified clinical SPI; clinical alerts in profile remain locked.

---

## 2. Cryptographic Architecture & Data Minimization

### 2.1 Storage & Blind Indexing
- Patient mobile phones, emails, and emergency contact phones are stored exclusively as AES-256-GCM envelope ciphertexts (`PATIENT_PHONE_ENC_KEY_V1`, `PATIENT_EMAIL_ENC_KEY_V1`, `PATIENT_EMERGENCY_PHONE_ENC_KEY_V1`).
- Deterministic search indexes use HMAC-SHA256 blind indexing (`PATIENT_PHONE_LOOKUP_KEY_V1`, `PATIENT_EMAIL_LOOKUP_KEY_V1`).
- Blind index keys are cryptographically distinct from encryption keys.

### 2.2 List-View Privacy Masking
- In directory and list views, raw ciphertexts and HMACs are strictly omitted from payloads.
- Masked mobile: `+63 917 *** **42`.
- Masked email: `g***@synthetic-demo.local`.
- Full contact details are only decrypted on authorized single-resource profile requests.

### 2.3 Security Audit Trail (ISO 27001 A.8.15)
- Every patient profile view emits a structured audit record via `SecurityAuditService::logSecurityEvent`:
  ```json
  {
      "timestamp": "2026-10-30T07:43:00+08:00",
      "actor_type": "user",
      "actor_id": 1,
      "tenant_id": 1,
      "action": "patient.viewed",
      "resource_type": "patient",
      "resource_id": 42,
      "ip_address": "127.0.0.1",
      "context": {
          "chart_number": "2026-00042",
          "branch_id": 5,
          "actor_role": "staff"
      }
  }
  ```
- Context data is recursively scrubbed of all PII/PHI (`first_name`, `last_name`, `phone`, `email`, `address`, `dob`).

---

## 3. Browser & Transport Security

- **Headers:** `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache` are enforced on all directory and profile responses.
- **Client Storage:** Zero tokens or secrets are stored in `window.localStorage` or `window.sessionStorage`. Verified via Playwright automation.
- **Session Transport:** Authentication is maintained exclusively via encrypted, HttpOnly, SameSite session cookies.
