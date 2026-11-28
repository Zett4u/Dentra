# DENTRA V2 — SECURITY, AUTHORIZATION & TENANT ISOLATION REPORT

**Document ID:** `docs/engineering_program/05_SECURITY_AND_TENANT_ISOLATION_REPORT.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Date:** November 29, 2026  
**Auditor:** Principal Security Architect & Compliance Reviewer  
**Status:** `AUDITED & VERIFIED`  

---

## 1. Multi-Tenant Isolation Architecture

Multi-tenancy in DENTRA V2 is enforced fail-closed at the framework and database layers:

```
+----------------------------------------------------------------------------------------------------+
|                                MULTI-TENANT ISOLATION BOUNDARIES                                   |
|                                                                                                    |
|  [HTTP Ingress] ──> [TenantResolutionMiddleware] ──> Initializes TenantContext                     |
|                                                               │                                    |
|                                ┌──────────────────────────────┴──────────────────────────────┐     |
|                                ▼                                                             ▼     |
|                     [Eloquent Global Scopes]                                      [Authorizer Gate]|
|                     - TenantScope automatically appends:                          - Doctor PRC chk |
|                       WHERE tenant_id = ? AND branch_id = ?                       - Branch checks  |
|                     - Applied to: patients, appointments, visits, ledgers,         - Role RBAC      |
|                       invoices, payments, security_audit_events                   - Audit logging  |
+----------------------------------------------------------------------------------------------------+
```

---

## 2. Core Security & Compliance Safeguards

1. **Immutable Audit Trail:** `security_audit_events` logs all sensitive financial, clinical, and authentication events with real actor attribution (`actor_id`, `actor_type`, IP address, user agent, JSON context).
2. **Immutable Central Auth Trigger:** Database trigger `enforce_immutable_central_auth_origin_trigger` blocks any direct SQL tampering with central authentication origins.
3. **Data Protection & Encryption:**
   - Patient phone numbers are encrypted at rest using AES-256-CBC (`phone_ciphertext`, `phone_lookup_hmac`).
   - Clinical attachments in `visit_attachments` are accessed strictly via time-limited signed URLs.
   - Public queue TV display renders only ticket numbers and initials (`"DR17-002: J.D."`), strictly excluding patient diagnoses and full PHI.
4. **PCI Zero-PAN Invariant:** Primary Account Numbers (credit card PANs) and payment gateway credentials are never stored. Cashier records store only method token, amount, and reference code.
