# S1-UI-LEGACY-V1-MIRROR — SECURITY AND PRIVACY AUDIT

**Sprint Phase:** S1-UI-LEGACY-V1-MIRROR  
**Review Focus:** Preservation of DENTRA V2 Security & Privacy Boundaries in Mirrored UI

---

## 1. Security Architecture Retention

While the visual appearance mirrors Legacy V1, DENTRA V2 retains all enterprise security improvements and deliberately rejects Legacy V1's insecure architecture:

| Legacy V1 Insecure Pattern | DENTRA V2 Enforced Security Control | Verification Status |
| :--- | :--- | :--- |
| Direct MySQL connection in view scripts (`$db->prepare(...)`) | Service-layer repository abstractions with Eloquent and `TenantScope` fail-closed database queries. | **VERIFIED** |
| Plaintext email and phone numbers stored in table | Field-level envelope encryption (`AES-256-GCM`) with blind indexes (`HMAC-SHA256`). | **VERIFIED** |
| Insecure direct object reference (IDOR) via `$_GET['patient_id']` | Role-based authorization policies (`PatientPolicy::view`, `create`, `update`) enforcing tenant and branch scoping. | **VERIFIED** |
| Client-side token storage in `localStorage` | Zero browser token storage; state managed via secure, HttpOnly, SameSite session cookies. | **VERIFIED** |
| Client-controlled tenant switching | Server-authoritative `TenantContext` and `BranchContext` resolution via middleware. | **VERIFIED** |

---

## 2. Masking & Data Minimization

In accordance with Philippine Republic Act 10173 (Data Privacy Act) and DENTRA V2 privacy guidelines:
1. **List View Masking:**
   - Patient contact phone numbers are masked in directory listings: `+63 917 *** **42`.
   - Contact email addresses are masked or excluded from list payloads.
2. **Authorized Profile Decryption:**
   - Full decrypted contact details are only retrieved upon explicit profile drawer request (`GET /app/patients/{patient}`), requiring active `patients.view` capability within the same tenant.
3. **Audit Event Emission:**
   - Every profile view triggers a scrubbed `patient.viewed` audit event recording the actor user ID, tenant ID, and timestamp without writing plaintext PHI to audit logs.
