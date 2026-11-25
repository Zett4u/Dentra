# DENTRA V2 — Module 2.6.4 True Invitation Concurrency Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_4_TRUE_INVITATION_CONCURRENCY_REPORT.md`
**Phase:** Module 2.6.4 — Phase 2 (Genuine Parallel Multi-Process Concurrency Proof Against MySQL 8.4 InnoDB)
**Date:** `2026-11-25`

---

## 1. Database Engine & Locking Architecture Verified

- **Active Test Database Engine:** Verified via `information_schema.TABLES` on `clinic_v2_phpunit_test`: `workforce_invitations`, `users`, `tenant_memberships`, and `security_audit_events` all run on **MySQL 8.4 `InnoDB`**, which enforces genuine row-level pessimistic `SELECT ... FOR UPDATE` locks across independent OS processes.
- **Locked Implementation ([`FrontendFoundationController::setupWorkforceAccount()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L1751-L1900)):**
  - Executes inside a single `DB::transaction(...)` with `->lockForUpdate()` on `WorkforceInvitation`, existing `User`, and existing `TenantMembership`, revalidating `pending` status and expiration atomically inside the lock.

---

## 2. Two-Process Simultaneous Race Test ([`InvitationConcurrencyTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Auth/InvitationConcurrencyTest.php))

- **Methodology:** Commits an isolated `WorkforceInvitation` row to MySQL 8.4 InnoDB (`beginDatabaseTransaction()` overridden as no-op with strict `_test` database safety guard) and spawns **two independent PHP CLI OS processes** via `proc_open()`, synchronized on a shared `microtime(true) + 0.35s` barrier before both simultaneously dispatch `POST /invitations/workforce/setup` on the exact same raw token.
- **Execution Result:** **`1 passed (13 assertions)` in `1.35s`, exit `0`**.

| Concurrency Invariant Required | Observed Outcome | Status |
|---|---|---|
| **Two simultaneous requests target same invitation** | Both child processes (`p1`, `p2`) exited `0` after racing past the `0.35s` barrier | **PASS** |
| **Exactly 1 succeeds & 1 is rejected** | Exactly `1` redirected to `home`; exactly `1` redirected to `/login?error=INVITATION_ACCEPTED` | **PASS** |
| **Only 1 user & 1 active membership created** | `users` count = `1`; `tenant_memberships` (`active`) = `1`; `branch_memberships` (`active`) = `1`; `dentist_profiles` = `1` | **PASS** |
| **Invitation final state & audit count** | `workforce_invitations.status = 'accepted'`; `security_audit_events` (`workforce.invitation.setup_completed`) count = `1` | **PASS** |
| **Expired, revoked & suspended rejection** | Verified alongside in `DirectLoginAndLogoutTest::test_low01_...` (`13/13` passing) | **PASS** |
