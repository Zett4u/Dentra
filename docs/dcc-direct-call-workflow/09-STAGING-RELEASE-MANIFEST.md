# 09 — Phase 11 Staging Release Manifest

**Release Scope:** DCC Direct Call-to-Now-Serving (`Call` / `Next Patient` -> `NOW SERVING` -> Patient Workspace), Active Encounter Protection (`422` + `Open Active Workspace` blocking silent encounter overwrite), Queue Call `DR2-20261202-001` HTTP 422 Fix, Global Collapsed Sidebar Default across roles, Walk-In Assign/Unassign, Encounter Follow-Up `<CreateAppointmentModal />` reuse, and Safeguarded Staging SMTP Delivery (`MAIL_MAILER=smtp` with `MAIL_ALLOWED_RECIPIENTS` fail-closed safelist, reschedule copy/timezone fixes, and worker-safe `ClinicalReceiptMail` scope handling).

## Git Commit & Branch Ancestry
- **Repository:** `https://github.com/Zett4u/Dentra.git` (`/home/zendrick/projects/Clinic`)
- **Previous Verified Staging Baseline:** `c8f15a3b6d7469041a5b2f8be4d0527fdbdcd3c6`
- **Feature Branch (`fix/queue-appointment-clinical-workflow`):**
  - `b2a8c344ce672be1953c238adebf385f610be829` — Initial direct Call-to-Now-Serving, sidebar, walk-in unassign, follow-up modal reuse, and docs `01–08`
  - `2db89557d9dc1aaf0feadddb42ead4cff6b4c3ca` — Active Encounter Protection on backend (`CallQueuePatientAction`, `ClaimNextQueuePatientAction`) and frontend (`DCC/CommandCenter.tsx`)
  - `38e1c30194703aac8e08e5a3a099819bd284ba69` — Safeguarded email workflow fixes (`AppServiceProvider`, `config/mail.php`, `docker-compose.dokploy.yml`, `RescheduleAppointmentAction`, `TransactionalEmailService`, `ClinicEmailIdentityResolver`, `AppointmentConfirmationMail`, `ClinicalReceiptMail`, email jobs/templates, `BranchReplyToAndEmailWorkflowsTest`)
- **Merged Staging Target Commits:**
  - `2cc540ea0b5d51085aec8d80741563d1d2d6a6ce` (Phase 11 queue/clinical merge)
  - `1502b621293c192b388cf285b435a503ed7de565` (Final Phase 11 + safeguarded email merge deployed to `origin/staging`)

## Clean Working Tree Preservation
- Merged strictly via isolated git worktree without resetting or altering unrelated pre-existing uncommitted files in `/home/zendrick/projects/Clinic`.
- Production remains strictly untouched.
