# S1-01.1 OFFLINE AND RESILIENCE: Environmental & Failure Controls

**Document ID:** GATE-S1-01.1-RESILIENCE  
**Date:** 2026-10-28  
**Status:** AUDITED  

---

## 1. Test Harness Resilience

1. **Disposable Ephemeral Lifecycle:**
   - All tests execute within disposable, single-use container networks (`dentra-s0`).
   - Containers are spun up, tested, stopped, and removed without leaving lingering background processes or persistent volume attachments.
2. **Crash & Connection Recovery:**
   - Verified that if the database is unreachable or the host fails the allowlist, the harness fails closed immediately (exit code `1` or `2`) rather than hanging or retrying endlessly.
   - Child workers handling chart number generation properly handle process exit codes and STDERR streaming on failure.

---

## 2. Clinical Offline & Disaster Recovery Planning

1. **PWA Offline Boundaries:**
   - DENTRA V2 will be installable as a mobile-friendly PWA for patient convenience, but **not** a promise of full offline clinical database operations.
   - Outage contingency requires clinic staff to utilize manual paper intake forms and post-restoration reconciliation procedures.
2. **No Assumed 72h Lease or 14-Day Grace:**
   - No arbitrary offline entitlement leases are fabricated. All subscription continuity policies will require explicit clinic and Xoftware agreement during Stage 2.
