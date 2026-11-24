# DENTRA V2 — Module 2.2 QA Subscription Fixture Audit

**Document ID:** `docs/testing/DENTRA_MODULE2_2_QA_FIXTURE_AUDIT.md`
**Phase:** Module 2.2 — Phase C
**Date:** 2026-11-25
**Verdict:** **`STALE FIXTURE EXPIRY RISK CONFIRMED IN MANIFEST/SEEDER — LIVE STAGING DB NOT VERIFIED (AUTHORIZED STAGING CHECK REQUIRED)`**

---

## 1. Authoritative Three-Clinic Staging Fixture Inspection

Inspected [`DENTRA_STAGING_THREE_CLINIC_DATA_MANIFEST.md`](file:///home/zendrick/projects/Clinic/DENTRA_STAGING_THREE_CLINIC_DATA_MANIFEST.md) (seeded `2026-11-06`) and [`app/Console/Commands/SeedThreeClinicStagingCommand.php`](file:///home/zendrick/projects/Clinic/app/Console/Commands/SeedThreeClinicStagingCommand.php#L98-L240):

| Scenario ID | Org UUID (`xoftware_org_id`) | Intended Plan | Intended Sub State | Manifest Expiry (`2026-11-06` run) | Seeder Logic (`SeedThreeClinicStagingCommand.php:344-358`) | Live Staging DB Observed | UAT Accounts |
|---|---|---|---|---|---|---|---|
| **`QA-CLINIC-A`** | `f71680b9-fa6a-4781-8261-25961b332203` | `clinic-pro` | `active` | **`2026-11-21`** *(past as of `2026-11-25`)* | `$nowManila->copy()->addDays(15)` (intentional 15-day window from run date; `grace_period_ends_at = null`) | **`NOT VERIFIED`** *(no authorized staging DB access)* | `qa.owner.clinica@qa.staging.xoftwarex.com`, `qa.admin.clinica@...`, `qa.doctor.clinica@...` (`PRC-0018961`), `qa.staff.clinica@...` |
| **`QA-CLINIC-B`** | `15fba33b-edc5-4112-b139-944f19005790` | `clinic-pro` | `expired` | `2026-10-17 12:03:47` (grace ended `2026-10-31`) | Fixed `Carbon::parse('2026-10-17 12:03:47', 'Asia/Manila')` | **`NOT VERIFIED`** | `qa.owner.clinicb@qa.staging.xoftwarex.com`, `qa.admin.clinicb@...`, `qa.doctor.clinicb@...` (`PRC-0018962`), `qa.staff.clinicb@...` |
| **`QA-CLINIC-C`** | `04d2d345-7ac6-42da-acc5-07ab2a599f4a` | `clinic-starter` | `active` | **`2026-11-21`** *(past as of `2026-11-25`)* | `$nowManila->copy()->addDays(15)` | **`NOT VERIFIED`** | `qa.owner.clinicc@qa.staging.xoftwarex.com`, `qa.admin.clinicc@...`, `qa.doctor.clinicc@...` (`PRC-0018963`), `qa.staff.clinicc@...` |

### Local Test Database (`clinic_v2_testing`) Read-Only Check
Queried read-only on `2026-11-25`:
- Local `clinic_v2_testing` contains only local dev/QA fixtures:
  1. `id=1` (`dentra-dev-clinic`, `team_based`, `clinic-pro`, `active`, `expires_at = 2026-12-19 15:46:49`)
  2. `id=2` (`dentra-expired-readonly`, `team_based`, `dentra_pro`, `expired`, `expires_at = 2026-11-17 04:51:44`)
- `QA-CLINIC-A`, `QA-CLINIC-B`, and `QA-CLINIC-C` do **not** live in local `clinic_v2_testing` (they are staging fixtures on `dentra_staging`).

---

## 2. Root Cause Determination (`Nov 21, 2026` Expiry)

Evaluating all 5 possibilities from Phase C:
1. **Intentionally short-lived seeder window (`YES`):** `SeedThreeClinicStagingCommand.php:346` explicitly assigned `$nowManila->copy()->addDays(15)` on `2026-11-06`, setting `expires_at` for Clinic A and Clinic C to **November 21, 2026**.
2. **Are accounts expired or renewed in live staging (`NOT VERIFIED`):** Without authorized staging DB or Central `xoftware_staging` inspection, it cannot be verified whether `QA-CLINIC-A` and `QA-CLINIC-C` remain expired (`2026-11-21`), entered `EXPIRED` / `SUSPENDED` via scheduler/webhooks, or were renewed by Central Xoftware X.
3. **Never fabricate active paid subscriptions or bypass via `/dev/session-login`:** Outside `local`/`testing` + `APP_DEBUG=true`, `/dev/session-login` aborts `404`. Furthermore, under the Xoftware X Commercial Authority Contract, active staging QA subscriptions must come authoritatively from Central `staging.xoftwarex.com` (webhook or M2M assertion sync) or an explicitly authorized staging fixture command — never improvised DB tampering or bypassed entitlement guards.

---

## 3. Proposed Test-Only QA Fixture Refresh Plan *(Do Not Execute Without Authorization)*

| Clinic | Intended Plan | Intended UAT State | Documented Nov 6 Expiry | Required UAT State | Proposed Test-Only Action (Authorized Pre-UAT) | Required Approval |
|---|---|---|---|---|---|---|
| **`QA-CLINIC-A`** | `clinic-pro` | Active Pro (`ACTIVE`) | `2026-11-21` *(stale; live `NOT VERIFIED`)* | `ACTIVE` (`expires_at` in future, e.g. `+30 days`) | 1. Inspect `tenant_subscriptions` row for `QA-CLINIC-A` read-only.<br>2. If expired in Central (`xoftware_staging`) & DENTRA (`dentra_staging`), renew synthetic subscription on **Central Staging (`WS2`)** so Central dispatches authoritative signed `subscription.activated` / `entitlement.updated` webhook + version bump (or run explicitly authorized `php artisan dentra:seed-three-clinics --apply --scenario=QA-CLINIC-A` after Central alignment). | **Project Owner + WS2/Staging Operator** |
| **`QA-CLINIC-B`** | `clinic-pro` | Expired Read-Only (`EXPIRED`) | `2026-10-17` *(grace ended `2026-10-31`)* | `EXPIRED` (`0` operational write caps) | Read-only verify `status = 'expired'` and intact historical records (`QA-B-*`); zero write mutations needed. | **Project Owner (Read-Only Verify)** |
| **`QA-CLINIC-C`** | `clinic-starter` | Active Starter (`ACTIVE`) | `2026-11-21` *(stale; live `NOT VERIFIED`)* | `ACTIVE` (`patients`, `appointments`; Billing & EMR gated) | 1. Inspect `tenant_subscriptions` row for `QA-CLINIC-C` read-only.<br>2. If expired, renew synthetic Starter subscription authoritatively via **Central Staging (`WS2`)** signed webhook + version bump (or explicitly authorized seeder refresh). | **Project Owner + WS2/Staging Operator** |
