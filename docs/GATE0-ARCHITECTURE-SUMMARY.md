# XOFTWARE ECOSYSTEM — GATE 0 ARCHITECTURE PACKAGE
## SUMMARY AND ACCEPTANCE CRITERIA

---

# GATE 0 ACCEPTANCE CRITERIA

Gate 0 has been reviewed, accepted, and LOCKED. The following 16 architectural requirements were confirmed as the approved baseline prior to Gate 1 implementation.


1. [ ] **Multi-Tenant Boundary:** The architecture enforces strict multi-tenant isolation via a global query scope (`TenantScope`) that CANNOT be bypassed by application-level controllers. The tenant ID is ALWAYS derived from server-side authenticated state, NEVER from client input (URL, body, or header).
2. [ ] **Branch Boundary:** The architecture enforces a secondary isolation boundary for physical branches via a `BranchContext` and explicit branch membership requirements, derived strictly from server-side state.
3. [ ] **External Identity Mapping:** The architecture delegates primary authentication to Xoftware X (OIDC) and maps identities strictly using a composite unique key of `(issuer, subject)`.
4. [ ] **Idempotent Identity Creation:** The database schema enforces duplicate identity prevention at the structural level via a `UNIQUE` constraint, acting as the final authoritative guard against race conditions during registration.
5. [ ] **Fail-Closed Authorization:** All Laravel Policies default to denying access when a user's role, tenant context, or branch context is unknown, unverifiable, or mismatched.
6. [ ] **Data Classification:** Every data field in the system is classified (Public, Internal, Confidential, Sensitive, Highly Sensitive) prior to database schema creation.
7. [ ] **Cryptographic Treatment:** All Highly Sensitive data (PHI, clinical notes, diagnosis, treatment) and specific Sensitive data (email, phone) are encrypted at rest using AES-256-GCM.
8. [ ] **Searchable Encryption:** Encrypted fields requiring search capabilities (email, phone) implement a separate deterministic HMAC-SHA256 lookup column, with strict key separation from the encryption key.
9. [ ] **Cryptographic Versioning:** All encrypted fields utilize a JSON cryptographic envelope containing a version identifier (`kid`) to support future key rotation without data loss.
10. [ ] **Channel Abstraction:** Business domains never directly interface with external communication APIs. All communications route through a central `NotificationService` that selects channel adapters based on tenant configuration and user preference.
11. [ ] **Privacy by Design in Channels:** The architecture strictly prohibits the inclusion of clinical diagnosis, treatment details, or medical history in unauthenticated external channels (email, SMS, push).
12. [ ] **Immutable Audit Logging:** All security-relevant actions and sensitive state changes are recorded in an append-only audit log. The runtime database user is explicitly denied `DELETE` privileges on the audit log tables.
13. [ ] **Realtime Channel Authorization:** WebSocket channels via Laravel Reverb are strictly authorized. Users can only subscribe to channels corresponding to their verified tenant and branch memberships.
14. [ ] **Subscription Lifecycle & Read-Only Mode:** The system enforces subscription state (Active, Expiring, Expired) independently of tenant existence. An expired tenant retains login and read-only access (including Data Export) but is strictly blocked from write/operational capabilities at the backend level.
15. [ ] **Tenant Data Portability:** A formally modeled Data Export Service allows authorized tenant administrators to asynchronously gather and download an encrypted, strictly tenant-scoped archive of their data, ensuring zero data hostage scenarios even if expired.
16. [ ] **Legacy Reference Policy:** The legacy system (`ProjectClinic`) is explicitly designated as a behavioral and business reference only. No legacy code, SQL structures, or security models will be directly migrated or copied into the V2 system.

---

# ADVERSARIAL "WHAT IF" REVIEW

The architecture has been subjected to threat modeling and adversarial review. Below are key scenarios and the structural defenses in place.

**Scenario A: Database Leakage**
*What if a malicious actor obtains a complete dump of the production database?*
- **Impact:** The attacker possesses the ciphertext but not the decryption keys (which are managed externally via a KMS/Vault and injected at runtime).
- **Defense:** A database dump exposes non-encrypted structural and lower-classification fields according to the approved data-classification model, while encrypted PII/PHI fields remain protected by externally managed keys. The exact exposure must be evaluated against the approved field-level classification. Passwords are hashed using Argon2id and cannot be reversed. The blast radius is heavily contained to non-sensitive structural data.

**Scenario B: Compromised Application Server**
*What if an attacker gains RCE (Remote Code Execution) on the PHP-FPM container?*
- **Impact:** The attacker can access the environment variables (including current encryption keys) and the database.
- **Defense:** Incident response requires immediate revocation of the current keys in the KMS. The cryptographic versioning allows the system to rotate keys. Historical data encrypted with previous, uncompromised keys remains secure if the attacker only accessed the current active keys. The audit log (being append-only and potentially shipped to external SIEM) provides a forensic trail of the attacker's actions.

**Scenario C: Malicious Tenant Administrator**
*What if a clinic administrator goes rogue and attempts to access data from another clinic?*
- **Impact:** Attempted cross-tenant data breach.
- **Defense:** The application physically cannot construct a query for another tenant because the `TenantScope` automatically injects `WHERE tenant_id = ?` based strictly on the administrator's server-verified membership. URL manipulation (`?tenant_id=other`) is ignored. Cross-tenant access is structurally impossible without raw database access.

**Scenario D: IDOR (Insecure Direct Object Reference)**
*What if an authenticated patient modifies an API request to request invoice ID `105` instead of their own invoice `104`?*
- **Impact:** Attempted unauthorized access to billing data.
- **Defense:** The request routes through `InvoicePolicy`. The policy verifies if the authenticated user owns invoice `105`. It returns `false`, yielding a `403 Forbidden` (or `404 Not Found` to prevent enumeration). The request never reaches the business logic.

**Scenario E: Malicious File Upload**
*What if a user uploads a PHP webshell disguised as a PDF attachment for a clinical visit?*
- **Impact:** Attempted RCE.
- **Defense:** The system validates the MIME type based on file content, not extension. The file is stored outside the web root (e.g., in an S3 bucket or non-public storage path). The file is served via a signed URL or dedicated download controller. At no point does the web server (Nginx) attempt to execute the file.

---

# GATE 0 FINAL STATUS

```
Status:          LOCKED
Human Approval:  APPROVED
Locked Date:     2026-10-04
```

Gate 0 Architecture has been reviewed and explicitly approved by the designated human reviewer.

The architecture is now LOCKED and serves as the authoritative architectural baseline for all subsequent implementation gates.

Gate 1 Foundation implementation has been authorized, completed, and independently audited under the approved Gate 0 architecture (Commit `03cc66b`).

Gate 2 Patient Domain is authorized to begin architectural design.

Any change affecting Gate 0 architectural invariants requires an explicit escalation and formal reopening of Gate 0 before any downstream gate proceeds.

**END OF GATE 0 PACKAGE.**
