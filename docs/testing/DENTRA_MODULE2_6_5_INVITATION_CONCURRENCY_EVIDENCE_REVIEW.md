# DENTRA V2 — Module 2.6.5 Invitation Concurrency Evidence Review

**Document ID:** `docs/testing/DENTRA_MODULE2_6_5_INVITATION_CONCURRENCY_EVIDENCE_REVIEW.md`
**Phase:** Module 2.6.5 — Section 5 Independent Concurrency & Test Log Verification
**Date:** `2026-11-25`

---

## 1. Verification of `InvitationConcurrencyTest.php` (`lines 1–205`)

Inspected [`tests/Feature/Auth/InvitationConcurrencyTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Auth/InvitationConcurrencyTest.php) and persisted execution output in `steps/64965/output.txt` (`2026-11-25T12:46:43+08:00`):

- **Two Independent OS Processes & DB Connections:** `lines 146–147` spawn two separate `PHP_BINARY` child processes (`$p1`, `$p2`) via `proc_open()`. Each child process boots its own Laravel container (`bootstrap/app.php`) and opens its own independent MySQL connection to `clinic_v2_phpunit_test` (`$activeTestDb` verified `*_test`).
- **MySQL 8.4 InnoDB & Committed Fixture:** `line 25` overrides `beginDatabaseTransaction()` as no-op so the fixture `WorkforceInvitation` (`lines 78–94`) is committed to MySQL 8.4 `InnoDB` prior to spawning `$p1` and `$p2`.
- **Synchronized Barrier:** `lines 101, 114–116` hold both child processes in `while (microtime(true) < $targetBarrier) { usleep(5000); }` (`+0.35s` ahead) so both dispatch `POST /invitations/workforce/setup` against the exact same raw token simultaneously.
- **Verified Assertions (`1 passed, 13 assertions` in `1.35s`, exit `0`):**
  - Both child processes exit `0`; `1` redirects to `home` and `1` redirects to `/login?error=INVITATION_ACCEPTED`.
  - Exactly `1` `User`, `1` active `TenantMembership`, `1` active `BranchMembership`, `1` `DentistProfile`, `1` `accepted` invitation, and `1` `workforce.invitation.setup_completed` audit row exist.
- **Genuine InnoDB Row-Lock Contention Proof:**
  - Prior to adding `beginDatabaseTransaction()` no-op (`task-64946` & `task-64952`, `storage/logs/laravel.log` timestamps `04:40:24` & `04:41:50`), both child processes blocked for the 50-second `innodb_lock_wait_timeout` and threw `SQLSTATE[HY000]: 1205 Lock wait timeout exceeded` on **`select * from workforce_invitations where token_hash = ... limit 1 for update`**, proving empirically that MySQL 8.4 InnoDB enforces blocking `FOR UPDATE` row locks on that exact query.
  - **Minor Observation:** `InvitationConcurrencyTest.php` prints `statusCode|Location` per child process without logging `CONNECTION_ID()` or per-process elapsed microseconds in stdout.

---

## 2. Reconciled Regression & Forensic Safety (`Section 6`)

Verified directly from persisted post-edit logs (`steps/64965/output.txt` & `steps/64971/output.txt`) with `0` edits:
- **PHPUnit:** `904 passed, 0 failed` (`6825` assertions, `235.71s`, exit `0`) + `InvitationConcurrencyTest` (`1 passed, 13 assertions`, `1.35s`, exit `0`).
- **Vitest:** `14/14` (`103/103`, `25.32s`) + `6/6` Patient (`29/29`, `4.92s`) = **`132/132` passed** (exit `0`).
- **Playwright (`01` + `02`, `6` viewports):** **`10/10` passed** (`4.3m`, exit `0`).
- **TypeScript & Vite Build:** `npx tsc --noEmit` (`0` errors, exit `0`); `npm run build` (`3588` modules, exit `0`).
- **Forensic DB & Evidence:** `7/7` protected `clinic_v2_testing` DB records (`INV-20261124-0001|30.00|30.00|0.00|paid|finalized|tx=1`) & `98/98` PNG hashes (`0` mismatches) intact; `STAGED=0`, `HEAD=65bea932a0a6c4f4e816f8250595c2eb3b22de4e`.
