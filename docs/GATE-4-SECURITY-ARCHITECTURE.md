# Gate 4: Security & Privacy Architecture

## 1. Purpose & Scope
**LOCKED:** This architecture provides the definitive security and privacy baseline for Xoftware Clinic. It dictates access control, data protection, network hardening, and compliance alignment for the entire clinical SaaS stack prior to frontend UI implementation. 
**REQUIRED:** The architecture must enforce strict tenant isolation, PHI protection, and cross-system trust boundaries.

## 2. Inherited Locked Architecture
**LOCKED:** The following components are inherited from Gate 3 and remain strictly immutable:
- Laravel 11.57.0 (PHP 8.2.12) & MySQL 8.4 (InnoDB)
- Laravel Octane 2.20.0 (REST + SSE)
- Redis for transient state/queues
- Centralized `TenantContext` & `BranchContext`
- Thin controllers, cohesive services, single source of truth database-first computation

## 3. Xoftware X + Clinic Architecture
**LOCKED:** Xoftware X operates as the master identity and commercial entitlement platform. Clinic operates as an independent multi-tenant SaaS application that receives identity context and entitlement synchronizations.

## 4. Security Principles
**REQUIRED:** 
- **Fail-Closed:** All capabilities and route access default to deny.
- **Defense in Depth:** Security controls applied at transport, routing, application, and data layers.
- **Least Privilege:** Users, subagents, and processes hold only the minimum necessary permissions.

## 5. Trust Boundaries
**LOCKED:** Boundaries exist between: Public Internet / Nginx Proxy / PHP-FPM / Octane Workers / MySQL / Redis.
**REQUIRED:** Inter-process communication must authenticate strictly. Cross-system trust between Xoftware X and Clinic relies on cryptographic verification, not IP allowlisting alone.

## 6. Assets & Data Classification
**REQUIRED:**
- **Level 3 (Restricted):** PHI, Medical Records, Prescriptions (Encryption at rest required).
- **Level 2 (Confidential):** Staff PII, Billing Data, Subscriptions.
- **Level 1 (Internal):** Application config, generic tenant settings.

## 7. Threat Actors
**REQUIRED:** Threat model encompasses Anonymous Attackers, Malicious Insiders (authorized staff/doctors abusing access), Compromised Third-Party Integrations, and Cross-Tenant Adversaries (Tenants attempting to escalate privileges).

## 8. Threat Model (Risk Analysis)
**REQUIRED:** The architecture mitigates STRIDE threats through the following risk register:

| Threat | Asset | Attack Path | Likelihood | Impact | Risk | Control | Residual Risk |
|---|---|---|---|---|---|---|---|
| Forged entitlement webhook | Entitlement state | forged webhook → Clinic | Medium | Critical | Critical | Signature + issuer + timestamp + MySQL idempotency | Low |
| Tenant ID substitution | PHI | API `tenant_id` manipulation | High | Critical | Critical | Server-side `TenantContext` + membership + BOLA policy | Low |
| Compromised X identity | Patient data | Valid X identity → unauthorized Clinic membership | Medium | Critical | Critical | Local membership authorization check | Medium |
| Cross-tenant data leak | Level 2/3 Data | Missing Eloquent `where` clause | High | High | High | Centralized capability check + global scope defense-in-depth | Low |
| Octane state bleeding | All state | Singleton container not flushed | Medium | High | High | `FlushContextListener` on request termination | Low |

## 9. Xoftware ↔ Clinic Trust Model (Tier-0 Boundary)
**LOCKED:** This boundary is a Tier-0/Tier-1 security boundary. 
**REQUIRED:** Clinic must explicitly protect against:
- Issuer/Audience confusion and `kid` manipulation.
- Key rotation races and stale signing keys.
- Token replay and webhook replay/ordering.
- Revoked Xoftware X users or revoked organization memberships.
- Compromised machine credentials (confused deputy).
- Provisioning replay and organization → tenant mapping substitution.

## 10. Identity & OIDC Security
**LOCKED:** Xoftware X is the authoritative Universal Identity Provider for Clinic ecosystem authentication.
**REQUIRED:** Clinic validates Xoftware X-issued OIDC tokens and maintains its own local user mapping, membership, tenant, role, capability, and resource authorization. External providers (Google/Microsoft) authenticate to Xoftware X, not directly into Clinic, unless a separately approved architecture explicitly permits it.

## 11. Authentication & Session Security
**LOCKED:** Argon2id is the primary hash with legacy bcrypt fallback.
**REQUIRED:** Sessions must be bound to `HttpOnly`, `Secure`, `SameSite=Strict` cookies.

## 12. Tenant / Branch / Membership Security
**REQUIRED:** Tenant-owned business queries MUST be tenant-scoped server-side and MUST fail closed when a tenant context is required but absent. The canonical tenant authorization mechanism remains `TenantContext` + authorization policy/capability + resource authorization. Global Eloquent scopes may be used as defense-in-depth but MUST NOT be the sole security boundary.

## 13. Authorization & Capability Security
**LOCKED:** Capabilities resolve server-side based on Xoftware X entitlements.
**REQUIRED:** Xoftware Super Admin should not automatically become an unrestricted tenant user. Support access must be explicit, least privilege, time-bounded where appropriate, and heavily audited.

## 14. PHI / PII Security
**LOCKED:** Sensitive patient data utilizes envelope encryption and HMAC deterministic searching.
**REQUIRED:** Raw PHI must never appear in URL parameters or cache keys.

## 15. Patient / Guardian Security
**LOCKED:** Guardian access uses `PatientPortalDelegation`.
**REQUIRED:** Delegations must strictly enforce `expires_at` and `revoked_at` states.

## 16. API Security
**REQUIRED:** All APIs implement rate limiting. Endpoints aligned with OWASP API Security Top 10 guidelines (protecting against BOLA/IDOR).

## 17. Webhook Security
**REQUIRED:** Redis replay detection is an optimization. Durable webhook uniqueness and idempotency MUST be enforced by MySQL constraints/transactional state.

## 18. Provisioning Security
**REQUIRED:** Tenant creation workflows from Xoftware X must be completely idempotent.

## 19. Subscription / Entitlement Security
**LOCKED:** Expired subscriptions gracefully degrade to read-only/export capabilities.
**REQUIRED:** Entitlement state must not be arbitrarily modified by Clinic local admins. Attackers must not be able to exploit webhook delays or Xoftware outages to obtain unauthorized write access.

## 20. Cryptography & Key Management
**LOCKED:** Envelope encryption utilizes distinct AES-256-GCM encryption keys and HMAC-SHA256 lookup keys.
**OPEN:** Dedicated KMS provider selection for envelope root key storage.

## 21. Database Security
**LOCKED:** MySQL 8.4 with strictly normalized data.
**REQUIRED:** Prepared statements only (handled natively by Eloquent). At-rest encryption via InnoDB tablespace encryption.

## 22. Redis Security
**REQUIRED:** Redis authentication mandated. Disable dangerous commands (`FLUSHALL`, `KEYS *`).

## 23. Queue / Worker Security
**REQUIRED:** Jobs carrying tenant-owned work MUST carry the immutable tenant identifier and resource identifiers required for execution. Workers MUST re-resolve tenant state server-side before establishing `TenantContext`. Serialized authorization state must never be treated as authoritative.

## 24. Outbox Security
**LOCKED:** Transactional outbox pattern used for reliable domain events.
**REQUIRED:** Outbox publishers must claim durable locking tokens to prevent race conditions.

## 25. SSE / Octane Security
**LOCKED:** `FlushContextListener` flushes state between Octane requests.
**REQUIRED:** SSE payloads must never contain PHI; they merely signal state invalidation.

## 26. File / Medical Document Security
**REQUIRED:** Medical documents MUST be stored in a private, non-public object-storage backend with server-side encryption, access controls, auditability, and short-lived authorized access URLs. S3-compatible storage is an approved implementation option subject to infrastructure review.

## 27. Communication Security
**REQUIRED:** Outbound emails/SMS must not contain PHI.

## 28. Network Security
**REQUIRED:** TLS 1.3 SHOULD be preferred. TLS 1.2 MAY be permitted only where required by an approved infrastructure/provider compatibility constraint, using strong approved cipher suites. Cleartext HTTP is prohibited for production sensitive traffic.

## 29. Browser / PWA Security
**REQUIRED:** Strict Content Security Policy (CSP), anti-clickjacking headers (`X-Frame-Options`), and strict MIME sniffing headers.

## 30. Logging / Audit Security
**REQUIRED:** Audit logs must track Actor, Action, Resource, Timestamp, and Context. PHI must be masked/scrubbed from all application logs.

## 31. Privacy Architecture
**REQUIRED:** Designed with reference to the Philippine Data Privacy Act (DPA). Must maintain a comprehensive Processing Inventory linking Data Category → Purpose → Activity → Controller/Processor → Legal Basis → Recipients → Retention → Controls → Rights. The architecture must explicitly recognize that deletion/erasure rights can be subject to lawful retention obligations.

## 32. Data Retention / Deletion
**REQUIRED:** The architecture must support configurable retention policies based on record type, jurisdiction, tenant policy, and legal requirements.
**PROPOSED:** 7-year default retention for clinical records, pending legal sign-off. 

## 33. Incident Response
**REQUIRED:** Standardized logging to SIEM for anomalous behavior detection (e.g. mass export events).
**OPEN:** Exact incident severity levels and escalation trees.

## 34. Backup / Disaster Recovery
**REQUIRED:** Encrypted, automated daily snapshots of MySQL with point-in-time recovery enabled.
**PROPOSED:** RPO of 5 minutes, RTO of 4 hours.

## 35. Supply-Chain Security
**REQUIRED:** `composer.lock` strictly enforced. CI pipeline must scan for known vulnerabilities using `composer audit`.

## 36. DoS / Resource Exhaustion
**REQUIRED:** Pagination mandatory for collections. Rate limiting mapped to IP and User IDs.

## 37. Security Control Matrix
**REQUIRED:** Matrix maps STRIDE threats to specific Eloquent scopes, Octane listeners, and middleware.

## 38. ISO Alignment Matrix
**REQUIRED:** ISO/IEC 27001:2022 / ISO/IEC 27002:2022 alignment must use the current 2022 Annex A control structure, including applicable controls such as A.5.15 Access Control, A.5.16 Identity Management, A.5.17 Authentication Information, A.5.18 Access Rights, A.8.2 Privileged Access Rights, A.8.3 Information Access Restriction, and other controls applicable to the identified risks. Do not use the obsolete ISO/IEC 27001:2013 A.9 numbering as the primary mapping. Architecture is also designed with reference to ISO/IEC 27701 (Privacy) and ISO/IEC 27033 (Network).

## 39. OWASP ASVS/API Mapping
**REQUIRED:** ASVS 5.0.x is the verification baseline. Level 2 is the minimum application-wide requirement, while Level 3 verification requirements MUST be applied to security-critical/high-impact components handling authentication, privileged administration, PHI, cross-tenant authorization, medical documents, payment-sensitive workflows, and Xoftware X ↔ Clinic trust boundaries where applicable. All mappings must use version-pinned requirements (ASVS 5.0.x).

## 40. Philippine Privacy Requirements
**REQUIRED:** Architecture supports DPA rights (Right to Access, Right to Erasure) via secure Data Export generation, accounting for lawful retention periods.

## 41. Residual Risk Register
**PROPOSED:** Acknowledge residual risk of authorized insider threats, mitigated through legal NDAs.

## 42. Security Invariants
**LOCKED:** No UI-only security. No duplicate authorization logic. No controller-level domain logic. 

## 43. Implementation Requirements
**REQUIRED:** Implementation must not introduce new packages without Gate review. Security tests must strictly cover IDOR/BOLA for all new endpoints.

## 44. Security Acceptance Criteria
**REQUIRED:** 100% coverage of defined authorization acceptance criteria and threat cases (allow, deny, tenant A → tenant B, branch escalation, expired entitlement, missing capability, queue worker isolation). No unreviewed critical/high exploitable dependency vulnerabilities may remain at Gate 4 release.

## 45. Independent Audit Requirements
**REQUIRED:** All implemented controls must be independently adversarially tested by a separate AI instance (Pro) before clearing the gate.

## 46. Gate 4 Exit Criteria
**REQUIRED:** This document must be formally reviewed, transitioned from PROPOSED/OPEN to LOCKED where necessary, and signed off by the Human Orchestrator.
