# S1-01.1 XOFTWARE INTEGRATION AUDIT: Status & Boundaries

**Document ID:** GATE-S1-01.1-XOFTWARE  
**Date:** 2026-10-28  
**Status:** READ-ONLY CONTRACT OBSERVED; STAGE 2 PREREQUISITES DEFINED  

---

## 1. Reference System Integrity

- **Directory:** `/home/zendrick/projects/Xoftware_X`
- **Observed Commit:** `c9b6201` (`feat/platform-completion-terms-catalog-sync`)
- **Modifications:** **0 files modified**. No database migrations, client registrations, or code changes made to Xoftware X.

---

## 2. Integration Boundary Summary

Per `docs/architecture/APPROVED-XOFTWARE-DENTRA-BOUNDARIES.md`:

| Domain | Authority | Operational Rule |
|---|---|---|
| Staff Identity & OIDC | Xoftware X | DENTRA acts as Relying Party (Auth Code + PKCE S256). Staff mapped by `(issuer, subject)`. |
| Patient Identity | DENTRA V2 | Patients authenticate locally to DENTRA; completely isolated from Xoftware staff OIDC. |
| SaaS Subscriptions & Entitlements | Xoftware X | Signed Ed25519 entitlement assertions with `jti` replay protection; verified locally by DENTRA. |
| Clinic Branches & Operations | DENTRA V2 | DENTRA owns branch topology, appointments, queues, visits, odontograms, and clinical billing. |
| Direct Webhook Mutation | **BLOCKED (G0-02)** | Webhook must only notify and enqueue entitlement reconciliation; direct mutation prohibited. |

---

## 3. Current Phase Implementation Status

- **Status in Stage 1:** **N/A for active execution.**
- All Xoftware OIDC and subscription integrations are deferred to Stage 2 per the Legacy-First Delivery Directive. Stage 1 focuses exclusively on core clinic workflows using local development context.
