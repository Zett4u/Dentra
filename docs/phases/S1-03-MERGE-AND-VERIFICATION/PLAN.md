# DENTRA V2 — S1-03 Controlled Merge, Post-Merge Verification and Legacy-First Handoff: Plan

**Phase Document ID:** `PHASE-S1-03-MERGE-PLAN`  
**Date:** 2026-10-29  
**Author:** Principal Software Architect, Laravel Release Engineer, DevSecOps Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Target Branch:** `sprint0/audit-and-foundation`  

---

## 1. Execution Plan Overview

```
┌────────────────────────────────────────────────────────────────────────┐
│               S1-03 CONTROLLED MERGE & HANDOFF PLAN                    │
├────────────────────────────────────────────────────────────────────────┤
│  Phase 1: Pre-Merge Commit, Ancestry, Diff, & Checkpoint Verification  │
│  Phase 2: Controlled Non-Fast-Forward Merge into sprint0/audit-...     │
│  Phase 3: Post-Merge Verification on Disposable MySQL 8.4 & Redis 7    │
│  Phase 4: Governance, Privacy, Key-Preservation, & Performance Review  │
│  Phase 5: ADR-002 Frontend Architecture & S1-06 Legacy-First Backlog   │
│  Phase 6: 10-File Integration Gate Package & Post-Merge Bundle (0600)  │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Step-by-Step Execution Plan

### Step 1 — Pre-Merge Safety Gate (Section 2)
1. Confirm `feature/s1-03-clinic-capabilities` is at `8b692ad` and `sprint0/audit-and-foundation` is at `4e2770f`.
2. Confirm clean working tree (`git status --short --branch`) and direct ancestry (`git merge-base --is-ancestor 4e2770f 8b692ad`).
3. Audit `git diff --stat 4e2770f..8b692ad` (41 files changed) to verify zero `.env`, `.sql`, `.sqlite`, `.tgz`, or `.bundle` files are tracked.
4. Confirm recoverable `0600` checkpoints exist in `/home/zendrick/.gemini/antigravity/brain/6370f918-e7fb-476e-aa60-6c570e76242f/scratch/`.
5. Confirm `symfony/mime` `v7.4.22` is present in `8b692ad:composer.lock`.
6. Verify historical `docs/phases/S1-03-CLINIC-ROLES-AND-CAPABILITIES/` (`190` tests) and closure `docs/phases/S1-03-1-SECURITY-AND-MERGE-READINESS/` (`210` tests) are both intact and distinct.

### Step 2 — Controlled Non-Fast-Forward Local Merge (Section 3)
1. Checkout `sprint0/audit-and-foundation` (`4e2770f`).
2. Execute `git merge --no-ff feature/s1-03-clinic-capabilities -m "merge(s1-03): controlled merge of clinic role, credentialing, capability cache, and CVE-2026-45070 closure"`.
3. Verify zero merge conflicts and capture the merge commit SHA (`6339dd8`).

### Step 3 — Post-Merge Verification Battery (Section 4)
1. Provision disposable `dentra-s0-mysql` (`mysql:8.4`, database `clinic_v2_testing`, non-root user `dentra_tester`) and `dentra-s0-redis` (`redis:7-alpine`) on isolated bridge network `dentra-s0-net`.
2. Execute on merged `sprint0/audit-and-foundation`:
   - `composer validate --no-check-all --strict`
   - `composer audit`
   - `php vendor/bin/phpunit` (Full suite: minimum `210` tests, `963` assertions)
   - `php vendor/bin/phpunit tests/Feature/Security/ClinicRoleAndCapabilityTest.php` (`34` tests, `232` assertions)
   - Combined security, patient policy, tenant/branch isolation, and capability resolver suites (`122` tests, `605` assertions)
   - `php artisan route:list` (`16` routes)
   - `php vendor/bin/pint --test` on the 19 modified PHP files (`0` issues)
   - `php vendor/bin/pint --test` across the full repository (reported separately).
3. Tear down disposable containers (`dentra-s0-mysql`, `dentra-s0-redis`, `dentra-s0-net`).

### Step 4 — ADR-002 & S1-06 Legacy-First Handoff Preparation (Sections 5–9)
1. Author [`docs/architecture/ADR-002-FRONTEND-ARCHITECTURE.md`](file:///home/zendrick/projects/Clinic/docs/architecture/ADR-002-FRONTEND-ARCHITECTURE.md) defining the Inertia v2 + React 19 + TypeScript + Tailwind CSS v4 architecture and PoC gates.
2. Perform read-only source inspection of Legacy V1 patient modules (`staff_create_patient.php`, `staff_edit_patient.php`, `ajax_get_patients.php`, `ajax_get_patient_record.php`, `ajax_patient_clinical_intake.php`) and map them against DENTRA V2's `Patient`, `PatientCryptoService`, `ChartNumberService`, `PhoneNormalizationService`, `PatientBranchAssignment`, `PatientPolicy`, and `CapabilityResolverService`.
3. Publish the 10-file `docs/phases/S1-03-MERGE-AND-VERIFICATION/` gate package, commit on `sprint0/audit-and-foundation`, create a `0600` post-merge Git bundle, and stop.
