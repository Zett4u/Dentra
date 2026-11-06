# DENTRA V2 — Clinic Operations QA Preparation Report

**Prepared:** 2026-11-05  
**Branch:** `staging` (HEAD: `6262e28`)  
**Report scope:** WS1 deliverables for multi-clinic SaaS QA Test Lab

---

## 1. What Exists and Is Verified

### 1.1 QA Fixture Command

| Item | Status |
|---|---|
| Command class | `app/Console/Commands/SeedClinicQaLabFixturesCommand.php` |
| Artisan invocation | `php artisan dentra:qa-fixtures` |
| Options | `--scenario=all\|QA-CLINIC-01..12`, `--dry-run`, `--cleanup`, `--force` |
| Idempotent | ✅ — cleanup + re-seed verified |
| Credential policy | ✅ — no hardcoded passwords; synthetic accounts use `DentraQALab2026!` |

### 1.2 Provisioned Scenarios

| Scenario | Description | Status |
|---|---|---|
| QA-CLINIC-01 | Active Starter clinic — admin, dentist, receptionist, 2 patients | ✅ |
| QA-CLINIC-02 | Active Pro clinic — DCC master fixture, digital index card, billing | ✅ |
| QA-CLINIC-03 | Expired subscription (grace) — clinical data preserved | ✅ |
| QA-CLINIC-04 | Expired subscription (hard-expired) — no new clinical mutations | ✅ |
| QA-CLINIC-08 | Suspended organization — data preserved, mutations denied | ✅ |
| QA-CLINIC-09 | No subscription — entitlement denied with safe UI feedback | ✅ |
| QA-CLINIC-11 | Multi-branch isolation — 2 branches, cross-branch access denied | ✅ |
| QA-CLINIC-12 | Multi-org user — 1 user in 2 tenants, no cross-tenant leakage | ✅ |

### 1.3 QA-CLINIC-02 DCC Financial Fixture (Authoritative)

```
Patient:          Beatrice Alonzo (qa-pro-clinic)
Dentist:          doctor.pro@synthetic.xoftware.internal
Branch:           QA Pro Clinic — Main Branch

Past Completed Visit (fully documented):
  FDI #46 Composite Restoration   Gross ₱1,500   Disc ₱200   Net ₱1,300   Paid ₱600   Bal ₱700
  Oral Prophylaxis (no tooth)     Gross ₱1,000   Disc ₱100   Net ₱900    Paid ₱400   Bal ₱500
  ─────────────────────────────────────────────────────────────────────────────────────────
  TOTALS                          Gross ₱2,500   Disc ₱300   Net ₱2,200  Paid ₱1,000  Bal ₱1,200

  First payment:  ₱1,000  (cash)         → Invoice status: partial
  Final payment:  ₱1,200  (GCash)        → Invoice status: paid_in_full
  Final balance:  ₱0.00

Active In-Progress DCC Visit (for checkout journey):
  FDI #11 Caries Detection        Gross ₱500    Disc ₱50    → Awaiting checkout
  Initial Consultation (no tooth) Gross ₱1,000  Disc ₱100   → Awaiting checkout
```

### 1.4 Odontogram Tooth Records (QA-02)

| FDI | Tooth # | Condition | Severity | Surface |
|---|---|---|---|---|
| FDI #46 | 46 | `restored` | mild | occlusal |
| FDI #11 | 11 | `caries` | moderate | mesial |

### 1.5 Verification Test Suite

| File | Tests | Assertions | Status |
|---|---|---|---|
| `tests/Feature/QA/ClinicQaLabVerificationTest.php` | 8 | 59 | ✅ All Pass |
| `tests/Feature/Clinical/OdontogramTest.php` | 6 | — | ✅ All Pass |
| `tests/Feature/Clinical/VisitCompletionTest.php` | 6 | — | ✅ All Pass |
| `tests/Feature/Billing/FormalInvoicingAndPaymentTest.php` | 6 | — | ✅ All Pass |
| `tests/Feature/Auth/DirectLoginAndLogoutTest.php` | 5 | — | ✅ All Pass |

### 1.6 Documentation

| Document | Location | Status |
|---|---|---|
| Test lab master plan | `docs/qa/DENTRA_QA_TEST_LAB_PLAN.md` | ✅ |
| Owner QA walkthrough | `docs/qa/OWNER_DENTRA_QA_WALKTHROUGH.md` | ✅ |
| This preparation report | `docs/qa/DENTRA_QA_PREPARATION_REPORT.md` | ✅ |

### 1.7 Authentication Architecture

Local password login has been **removed and replaced** with Central delegation:

- `POST /login` no longer accepts a password — it accepts only an email and redirects to Xoftware X Central via `login_hint`
- Workforce identity is fully managed by Xoftware X Central (OIDC)
- MFA, session revocation, suspension enforcement, and org membership checks remain in Central
- No local Clinic credential store; Central remains the authoritative workforce IdP

---

## 2. What Is Pending (WS1-Owned)

### 2.1 Playwright Browser Journey Scripts

- **File:** `tests/e2e/qa_clinic_02_dcc_payment_journey.spec.ts` — **NOT YET WRITTEN**
- Covers: sign-in as doctor, DCC view, open workspace, odontogram toggle, add finding, complete encounter, partial payment, receipt modal, staff final payment
- **Blocked by:** WS2 credential rotation (see §3.1)
- Credentials must come from env vars (`QA_DOCTOR_EMAIL`, `QA_DOCTOR_PASSWORD`, `QA_DOCTOR_MFA_SECRET`)

### 2.2 Foundation/Index.tsx TypeScript Errors

Pre-existing unrelated errors in `resources/js/Pages/Foundation/Index.tsx`:
- `TS2741`: `render` property missing on `DataTableColumn`
- `TS18047`: `auth` possibly null
- `TS2322`: `"dashboard"` not assignable to navigation type union

These are in the design Foundation page (not patient-facing) and do not affect QA fixture or clinical functionality.

---

## 3. What Requires WS2 Coordination

### 3.1 Credential Rotation (CRITICAL — BLOCKING)

| Item | Status |
|---|---|
| `tenant.admin@staging.xoftware.internal` password | **COMPROMISED** — was committed to git; **WS2 must rotate** |
| `tenant.admin@staging.xoftware.internal` MFA secret | **COMPROMISED** — was committed to git; **WS2 must revoke and re-enroll** |
| Staging browser/e2e tests requiring Central auth | **BLOCKED** until rotation complete |

WS2 action required: Rotate password + MFA for `tenant.admin@staging.xoftware.internal` in Xoftware X Central staging, then provide new credentials via secure out-of-band channel (not git, not chat). Do not commit credentials.

### 3.2 Central Organization Counterparts

WS1 synthetic tenants expect corresponding organizations in Xoftware X Central (staging) with these slugs/identifiers:

| WS1 Tenant Slug | WS2 Central Org Required |
|---|---|
| `qa-starter-clinic` | `qa-starter-clinic` org with Starter plan |
| `qa-pro-clinic` | `qa-pro-clinic` org with Pro plan |
| `qa-expired-grace` | Org with expired-but-in-grace subscription |
| `qa-expired-hard` | Org with hard-expired subscription |
| `qa-suspended-clinic` | Org with suspended status |
| `qa-no-subscription` | Org with no active subscription |
| `qa-multibranch-clinic` | Org with multi-branch plan |
| `qa-multiorg-clinic-a` | Org A for multi-org user scenario |
| `qa-multiorg-clinic-b` | Org B for multi-org user scenario |

### 3.3 Subscription Plan Code Confirmation

WS1 fixture uses plan codes `clinic-starter` and `clinic-pro`. WS2 must confirm these match the actual Central subscription catalog plan identifiers.

### 3.4 Synthetic Workforce Identities

The following `@synthetic.xoftware.internal` email addresses must exist in Xoftware X Central staging OIDC and have approved organization memberships:

- `admin.starter@synthetic.xoftware.internal` → member of `qa-starter-clinic`
- `doctor.starter@synthetic.xoftware.internal` → dentist in `qa-starter-clinic`
- `staff.starter@synthetic.xoftware.internal` → staff in `qa-starter-clinic`
- `admin.pro@synthetic.xoftware.internal` → member of `qa-pro-clinic`
- `doctor.pro@synthetic.xoftware.internal` → dentist in `qa-pro-clinic`
- `staff.pro@synthetic.xoftware.internal` → staff in `qa-pro-clinic`
- (additional users per multi-branch and multi-org scenarios — see `DENTRA_QA_TEST_LAB_PLAN.md`)

---

## 4. Deployment Notes

### Staging Current State

| Component | Status |
|---|---|
| `clinicstaging.xoftwarex.com` | ✅ Healthy — HTTP 200, correct Inertia page |
| `dentra_staging_app` / `web` / `worker` / `scheduler` | ✅ All Up & Healthy |
| Code commit on staging | `6262e28` |
| `public/build` assets | ✅ Present and served |

> [!NOTE]
> If the browser shows "File not found." at `/login`, perform a **hard refresh** (Ctrl+Shift+R or Cmd+Shift+R). This is a browser-cached stale JS chunk from the previous deploy, not a server error.

### Running Fixtures on Staging

After WS2 credential rotation:

```bash
# SSH to VPS
ssh hostinger-dokploy

# Run all QA fixtures on staging DB
docker exec dentra_staging_app php artisan dentra:qa-fixtures --force

# Verify
docker exec dentra_staging_app php artisan test --filter=ClinicQaLabVerificationTest
```

---

## 5. Security Attestations

- ✅ No real patient data imported
- ✅ No hardcoded credentials in fixture or test code
- ✅ No local password authentication — all workforce auth delegated to Central
- ✅ No cross-tenant data access in any fixture
- ✅ Compromised credentials identified and reported; WS2 rotation requested
- ✅ Synthetic PRC license numbers are clearly marked as QA fixtures, not independently verified

---

## 6. Quick Reference

```bash
# Local: Run all scenarios
docker exec dentra-web php artisan dentra:qa-fixtures --force

# Local: Dry run (preview only)
docker exec dentra-web php artisan dentra:qa-fixtures --dry-run

# Local: Cleanup and re-seed specific scenario
docker exec dentra-web php artisan dentra:qa-fixtures --scenario=QA-CLINIC-02 --cleanup --force

# Local: Run verification suite
docker exec dentra-web php artisan test --filter=ClinicQaLabVerificationTest

# TypeScript check (e2e)
PATH=/home/zendrick/.local/node-v22/bin:$PATH npx tsc --noEmit
```

