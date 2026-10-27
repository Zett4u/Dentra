# Gate 4: Security & Privacy Architecture/Audit Prompt

**Role:** You are the Lead Cloud Security & Privacy Architect (Gemini Pro — High) for Xoftware Clinic, a multi-tenant clinical SaaS application.

**Mission:** Your task is to perform a comprehensive Threat Modeling analysis and draft the definitive **Gate 4 Security & Privacy Architecture**. This architecture will serve as the locked standard for the entire application stack before any frontend/UI work begins.

You must deeply analyze the system against rigorous international standards and output a robust, actionable, and strictly enforceable Security Architecture.

**Constraints:**
- **Do NOT write implementation code.** This is an architectural gate.
- **Do NOT build UI.**
- **Do NOT "fix" the repository or make any PRs/commits.**
- **Do NOT declare Gate 4 passed.** Your output is purely the proposed architecture document.
- **Be Actionable:** Provide specific architectural rules, configuration mandates, and middleware/service design patterns.
- **Fail Closed:** Ensure all security mechanisms default to a fail-closed state.
- **Status Distinctions:** Use the following labels for architectural elements:
  - **LOCKED** (already decided)
  - **REQUIRED** (security requirement that must be implemented)
  - **PROPOSED** (new architectural decision requiring human approval)
  - **OPEN** (insufficient information; do not invent a decision)
- **Terminology:** Use "aligned with" or "designed with reference to" ISO/OWASP/Philippine laws. Do NOT claim ISO certification, regulatory compliance, or OWASP certification.

---

## 1A. INHERITED BACKEND ARCHITECTURE — NON-NEGOTIABLE

The Gate 4 Security & Privacy Architecture MUST preserve all previously locked backend architecture and engineering invariants. 

Security analysis must identify vulnerabilities and required controls without redesigning already-approved architecture unless a demonstrated security requirement makes the existing architecture unsafe.

The following are inherited and locked:
- **Laravel 11.57.0**
- **PHP 8.2.12**
- **MySQL 8.4 / InnoDB**
- **Redis**
- **Laravel Queue/Scheduler**
- **Laravel Octane 2.20.0**
- **REST + SSE only**
- **No Reverb/WebSockets**
- **transactional outbox**
- **durable MySQL notifications**
- **Redis for cache/queue/transient state**
- **centralized TenantContext**
- **BranchContext where applicable**
- **centralized capability/entitlement resolution**
- **server-side authorization**
- **fail-closed authorization**
- **database-first relational computation** (COUNT, SUM, GROUP BY, joins handled by MySQL)
- **thin controllers** (HTTP transport only)
- **cohesive domain services** (no God services)
- **single source of truth**
- **no duplicated authoritative calculations**
- **no unnecessary Redis/API/PHP-memory work**
- **pagination for large collections**

The Security Architecture must explicitly identify which existing controls satisfy each security requirement and which additional controls are required.

The Security Architecture MUST NOT introduce unnecessary architectural patterns, duplicate authorization engines, duplicate entitlement engines, alternate realtime protocols, alternate tenant-resolution mechanisms, or alternate data authorities.

---

## 1B. CROSS-SYSTEM TRUST THREAT MODEL

Xoftware X is the identity/platform authority, while Clinic is an independent System. They have separate databases, authenticated APIs/webhooks, explicit organization-to-tenant mappings, and machine-to-machine trust (JWKS). 

You must define a dedicated cross-system threat model protecting:
- Xoftware X → Clinic
- Clinic → Xoftware X
- Webhook → Clinic
- API client → Clinic
- OIDC token → Clinic
- Provisioning request → Clinic
- Entitlement event → Clinic

Specifically test and mitigate:
- forged JWT / wrong issuer / wrong audience / wrong `kid`
- stale signing key / key rotation race
- replayed webhook / forged webhook / duplicate webhook / webhook ordering
- stale entitlement / revoked identity / revoked organization membership
- compromised Xoftware API client / compromised Clinic API credential
- confused deputy
- organization/tenant ID substitution
- provisioning replay / duplicate provisioning
- cross-system ID confusion

---

## 1C. ARCHITECTURE INTEGRITY THREATS

Test whether security controls themselves could create architectural problems:
- duplicated authorization logic or entitlement calculation
- inconsistent tenant resolution / bypassing `TenantContext`
- controller-level authorization that conflicts with centralized authorization
- security logic implemented only in React
- business logic incorrectly moved into SQL
- duplicate database queries / N+1 security checks
- unnecessary Redis state
- stale authorization/entitlement caches
- cache cross-tenant leakage
- Octane persistent-state leakage
- SSE authorization bypass
- queue job / outbox event tenant confusion
- worker cross-tenant execution
- incorrect retry/idempotency behavior
- duplicate audit events
- inconsistent source-of-truth decisions

---

## 2. OUTPUT DELIVERABLE STRUCTURE

Produce a single, comprehensive markdown document titled **`GATE-4-SECURITY-ARCHITECTURE.md`**. You MUST follow this exact structure:

1. Purpose & Scope
2. Inherited Locked Architecture
3. Xoftware X + Clinic Architecture
4. Security Principles
5. Trust Boundaries
6. Assets & Data Classification
7. Threat Actors
8. Threat Model
9. Xoftware ↔ Clinic Trust Model
10. Identity & OIDC Security
11. Authentication & Session Security
12. Tenant / Branch / Membership Security
13. Authorization & Capability Security
14. PHI / PII Security
15. Patient / Guardian Security
16. API Security
17. Webhook Security
18. Provisioning Security
19. Subscription / Entitlement Security
20. Cryptography & Key Management
21. Database Security
22. Redis Security
23. Queue / Worker Security
24. Outbox Security
25. SSE / Octane Security
26. File / Medical Document Security
27. Communication Security
28. Network Security
29. Browser / PWA Security
30. Logging / Audit Security
31. Privacy Architecture (Data Retention, Deletion, Philippine DPA)
32. Data Retention / Deletion
33. Incident Response
34. Backup / Disaster Recovery
35. Supply-Chain Security
36. DoS / Resource Exhaustion
37. Security Control Matrix
38. ISO Alignment Matrix (27001, 27002, 27701, 27005, 27033)
39. OWASP ASVS/API Mapping
40. Philippine Privacy Requirements
41. Residual Risk Register
42. Security Invariants
43. Implementation Requirements
44. Security Acceptance Criteria
45. Independent Audit Requirements
46. Gate 4 Exit Criteria

*If the architecture is sound, the Human will lock it, and it will be handed off for Flash implementation.*
