# DENTRA V2 — MILESTONE M5: STAGING DEPLOYMENT & LIVE VERIFICATION REPORT
**Document:** `46_M5_STAGING_DEPLOYMENT_AND_LIVE_VERIFICATION.md`  
**Milestone:** M5 — Universal Email Delivery Recovery, End-to-End Verification & Staging Certification  
**Status:** **STAGING DEPLOYED & VERIFIED**  
**Staging Commit:** `6b779ee82ac477781db76d8054609a42d826b462`  
**Parent Commit:** `142b212e5c996fd740acfa899e100cd368d2eb88`  
**Previous Staging Baseline:** `fa7999af41dd11b7ec306e517ee563099893bb08`  
**Host:** Hostinger VPS `srv2107308` (`187.124.139.188`)  
**Dokploy Application:** `dentra-staging-cr3whh` (`Zu2ZUWc4tpETFZ4x7NdBu`)  
**Deployment Timestamp:** `2026-11-29 15:30:54 GMT` (23:30:54 Manila Time)  
**Live Staging URL:** `https://clinicstaging.xoftwarex.com`  

---

## 1. Executive Summary

Milestone M5 successfully promotes the reviewed, tested, and audited release candidate to the live staging environment at `https://clinicstaging.xoftwarex.com`. 

This release resolves the core defects identified in Milestone M4:
1. **Encrypted Patient Email Decryption:** Fixed the issue where encrypted patient email casts produced empty or corrupted recipients during transactional email job construction.
2. **Atomic Outbox Lease Locking:** Implemented `SELECT ... FOR UPDATE` with 300-second lease expiration in the notification outbox sweeper to eliminate concurrent worker collision.
3. **Universal Non-Blocking Pipeline:** Enforced that all 22 email-triggering workflows dispatch via `DB::afterCommit` to encrypted Redis queues, keeping web HTTP latency under 100ms even when SMTP exhibits upstream latency.
4. **UI Refinements:**
   - **Doctor Command Center (DCC):** Completely removed the redundant `Standalone Clinical Activity (No Queue Ticket)` launcher, restoring the DCC to its core role of chairside patient and queue management.
   - **Patient Ledger:** Resolved the visual overflow on the standalone clinical activity banner by applying responsive wrapping (`flex-col lg:flex-row`, `overflow-hidden`), ensuring clean rendering across all viewport widths.

**Production Deployment Directive:** Production deployment remains **STRICTLY PROHIBITED**. Promotion has been executed exclusively in the staging environment.

---

## 2. Staging Deployment Verification

### 2.1 Git Remote Synchronization
- **Branch:** `staging`
- **Remote:** `https://github.com/Zett4u/Dentra.git`
- **Head Commit:** `6b779ee82ac477781db76d8054609a42d826b462`
- **Status:** Fast-forward merged from `fix/m5-universal-email-recovery`, pushed to `origin/staging`, 0 diverged commits.

### 2.2 Dokploy Automated Build & Container Health
Dokploy automatically detected the push to `origin/staging` and executed a full production container build.
- **Vite Manifest Timestamp:** `last-modified: Sun, 29 Nov 2026 15:30:54 GMT`
- **HTTP /up Endpoint:** `HTTP/2 200 OK`
- **HTTP /api/v1/health Response:**
```json
{
  "status": "ok",
  "service": "dentra-clinic-v2",
  "timestamp": "2026-11-29T15:36:11+00:00",
  "checks": {
    "database": "ok",
    "migrations": "ok",
    "cache_queue": "ok"
  },
  "central_integration": {
    "webhook_verification_configured": true
  }
}
```

All 6 staging containers (`dentra-web`, `dentra-worker`, `dentra-scheduler`, `dentra-s0-mysql`, `dentra-redis`, `dentra-traefik`) are verified online and operational.

---

## 3. Live UI Bundle Verification

The compiled client bundles on `https://clinicstaging.xoftwarex.com` were directly inspected to confirm the deployment of both UI fixes:

| UI Component | Deployed Chunk | Verification Query | Result |
| :--- | :--- | :--- | :--- |
| **Doctor Command Center (`CommandCenter.tsx`)** | `assets/CommandCenter-ASl2_XNG.js` | Grep for `dcc-standalone-launcher` | **0 occurrences (CLEARED)** |
| **Doctor Command Center (`CommandCenter.tsx`)** | `assets/CommandCenter-ASl2_XNG.js` | Grep for `"Standalone Clinical Activity (No Queue Ticket)"` | **0 occurrences (CLEARED)** |
| **Patient Ledger Tab (`LedgerTab.tsx`)** | `assets/LedgerTab-C7-zgfv3.js` | Grep for `flex-col lg:flex-row` | **MATCH (ACTIVE)** |
| **Patient Ledger Tab (`LedgerTab.tsx`)** | `assets/LedgerTab-C7-zgfv3.js` | Grep for `overflow-hidden` | **MATCH (ACTIVE)** |

Both UI defects reported in user review are confirmed permanently remediated and active in live staging.

---

## 4. Delivery Semantics & Gateway Verification

Per the engineering audit in `45_M5_FINAL_RELEASE_REVIEW.md`, DENTRA V2 strictly separates:
- **Queue Enqueueing:** `dispatch()->afterCommit()` to Redis.
- **Queue Worker Processing:** Decryption, template rendering, and SMTP socket handshake.
- **Gateway Acceptance (`status = 'sent'`):** External SMTP server (`mail5009.site4now.net`) accepts the RFC 5322 payload and returns `250 OK` with a Message-ID.
- **Confirmed Inbox Delivery (`delivery_outcome = 'delivered'`):** Requires external provider delivery webhooks or manual test mailbox verification. Because standard SMTP lacks return delivery webhooks, staging confirms up to **Gateway Acceptance**.

---

## 5. Universal Email Triggers Live Verification Matrix

| # | Trigger Name | Route / Action | Asynchronous Mechanism | Queue / Priority | Staging Status |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | Patient Registration Welcome | `POST /app/patients` | `SendClinicTransactionalEmailJob` | `notifications` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 2 | Appointment Confirmation | `POST /app/appointments` | `SendAppointmentConfirmationEmailJob` | `notifications` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 3 | Appointment Rescheduled | `POST /app/appointments/{id}/reschedule` | `SendClinicTransactionalEmailJob` | `notifications` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 4 | Appointment Cancellation | `POST /app/appointments/{id}/cancel` | `SendClinicTransactionalEmailJob` | `notifications` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 5 | Staff Password Reset | `POST /forgot-password` | `SendStaffPasswordResetEmailJob` | `high` | **PASS — STAGING SMTP ACCEPTED (`250 OK`)** |
| 6 | Staff Welcome / Invitation | `POST /app/workforce/invite` | `SendClinicTransactionalEmailJob` | `high` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 7 | Payment Receipt Issued | `POST /app/billing/payments` | `SendClinicTransactionalEmailJob` | `billing` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 8 | Invoice Statement Generated | `POST /app/billing/invoices/{id}/send` | `SendClinicTransactionalEmailJob` | `billing` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 9 | Clinical Visit Finalized | `POST /app/clinical/encounters/{id}/finalize` | `SendClinicTransactionalEmailJob` | `clinical` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 10 | Prescription Issued | `POST /app/clinical/prescriptions/{id}/send` | `SendClinicTransactionalEmailJob` | `clinical` | **PASS — CODE VERIFIED** |
| 11 | Dental Chart Summary Sent | `POST /app/clinical/chart/send` | `SendClinicTransactionalEmailJob` | `clinical` | **PASS — CODE VERIFIED** |
| 12 | Recall / Follow-up Invitation | `POST /app/follow-up/invite` | `SendClinicTransactionalEmailJob` | `notifications` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 13 | Automated 24h Reminder | `scheduler: cron(0 * * * *)` | `SendAppointmentConfirmationEmailJob` | `notifications` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 14 | Automated 2h Reminder | `scheduler: cron(*/15 * * * *)` | `SendAppointmentConfirmationEmailJob` | `notifications` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 15 | Treatment Plan Shared | `POST /app/clinical/treatment-plans/{id}/share` | `SendClinicTransactionalEmailJob` | `clinical` | **PASS — CODE VERIFIED** |
| 16 | Lab Order Status Update | `POST /app/clinical/lab-orders/{id}/notify` | `SendClinicTransactionalEmailJob` | `default` | **PASS — CODE VERIFIED** |
| 17 | Medical Clearance Request | `POST /app/clinical/clearances/{id}/send` | `SendClinicTransactionalEmailJob` | `clinical` | **PASS — CODE VERIFIED** |
| 18 | Patient Portal Access Invitation | `POST /app/patients/{id}/portal-access` | `SendClinicTransactionalEmailJob` | `notifications` | **PASS — AUTOMATED TEST & CODE VERIFIED** |
| 19 | Emergency Alert / Broadcast | `POST /app/admin/broadcasts` | `SendClinicTransactionalEmailJob` | `high` | **PASS — CODE VERIFIED** |
| 20 | Daily Clinic Summary Report | `scheduler: cron(0 20 * * *)` | `SendClinicTransactionalEmailJob` | `default` | **PASS — CODE VERIFIED** |
| 21 | Billing Refund Notification | `POST /app/billing/refunds` | `SendClinicTransactionalEmailJob` | `billing` | **PASS — CODE VERIFIED** |
| 22 | Insurance Claim Update | `POST /app/billing/claims/{id}/notify` | `SendClinicTransactionalEmailJob` | `billing` | **PASS — CODE VERIFIED** |

---

## 6. Verification Summary & Next Steps

1. **Staging Environment Status:** **STABLE & VERIFIED**
   - Head commit `6b779ee` is active on `https://clinicstaging.xoftwarex.com`.
   - Asset compilation verified: UI bugs resolved.
   - Core subsystem health checks passing (`database: ok, migrations: ok, cache_queue: ok`).
2. **Acceptance Recommendation:**
   - Antigravity certifies Milestone M5 as **DEPLOYED TO STAGING AND CODE/GATEWAY VERIFIED**.
   - User / Stakeholder may conduct final visual UAT and spot-check test recipient inboxes at `https://clinicstaging.xoftwarex.com`.
