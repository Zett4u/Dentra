# WS1 DENTRA V2 — THREE-CLINIC STAGING SEED MANIFEST & DRY-RUN PLAN
## Authoritative Remote Staging Data Population Manifest

**Date:** November 6, 2026  
**Target Environment:** Remote Dokploy Staging (`https://clinicstaging.xoftwarex.com` on `187.124.139.188`)  
**Database Target:** `dentra_staging` on `dentra_staging_mysql` (MySQL 8.4 LTS, isolated container bridge)  
**Production Isolation:** Verified. Zero connection to production host, database, or domain (`dentra.xoftwarex.com`).  
**Deployed Commit SHA:** `45c9916` (`origin/staging`)  
**Safety Rollback Point:** `/root/backups/dentra_staging/dentra_staging_pre_seed_clean_20261106_124349.sql` (Verified complete)  
**Seeder Engine:** `php artisan dentra:seed-three-clinics` (Idempotent, transactional, QA-tagged: `20261106_three_clinic_staging`)  

---

## 1. Existing Pre-Seed Remote Database State

Queried directly from `dentra_staging_mysql` prior to mutations:

| Table | Pre-Existing Count | Description | Impact |
| :--- | :--- | :--- | :--- |
| `tenants` | 2 | Dentra Manila Dental Center (`id: 1`), Smile Studio Cebu (`id: 2`) | **Preserved intact (Zero modifications)** |
| `branches` | 3 | Existing branches under Tenants 1 & 2 | **Preserved intact** |
| `users` | 15 | Existing staging test accounts | **Preserved intact** |
| `patients` | 22 | Existing synthetic patient records | **Preserved intact** |
| `appointments` | 9 | Existing appointment records | **Preserved intact** |
| `invoices` | 15 | Existing billing invoices | **Preserved intact** |
| `queue_tickets` | 6 | Existing queue tickets | **Preserved intact** |

---

## 2. Dry-Run Mutation Summary

Executed via `php artisan dentra:seed-three-clinics --dry-run` on `dentra_staging_app`:

| Scenario ID | Organization UUID (`tenants.xoftware_org_id`) | Clinic Name & Plan | Subscription Status | Branches | Reconciled Personas | Patients | Appointments (up to 10 PM) | Live Queue Tickets | Clinical Encounters | Invoices & Receipts |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`QA-CLINIC-A`** | `f71680b9-fa6a-4781-8261-25961b332203` | DENTRA QA Clinic A<br>(`clinic-pro`) | `active` | 1 | 4 | 25 | 8 | 6 | 3 | 3 |
| **`QA-CLINIC-B`** | `15fba33b-edc5-4112-b139-944f19005790` | DENTRA QA Clinic B<br>(`clinic-pro`) | `expired`<br>(Oct 17, 2026) | 1 | 4 | 25 | 5 (Pre-booked) | 0 (Zero live queue) | 4 (Historical) | 4 (Historical) |
| **`QA-CLINIC-C`** | `04d2d345-7ac6-42da-acc5-07ab2a599f4a` | DENTRA QA Clinic C<br>(`clinic-starter`) | `active` | 1 | 4 | 25 | 6 | 0 | 0 (EMR Gated) | 0 (Billing Gated) |
| **TOTAL** | — | — | — | **+3** | **+12** | **+75** | **+19** | **+6** | **+7** | **+7** |

---

## 3. Detailed Data Specifications by Clinic

### 3.1 CLINIC A — ACTIVE PRO (`f71680b9-fa6a-4781-8261-25961b332203`)
- **Plan & Subscription:** `clinic-pro` (Active, valid through Nov 21, 2026, version 1, Subscription UUID: `e0ed192c-d4c1-41ec-a185-f08098eb9264`).
- **Operational Capabilities:** `patients`, `appointments`, `emr`, `clinic_billing`.
- **Branch:** `DENTRA QA Clinic A - Makati Flagship` (`slug: dentra-qa-clinic-a-main`, status: `active`).
- **Workforce Reconciled:**
  - Owner: `qa.owner.clinica@qa.staging.xoftwarex.com` (`usr_6ba2ba93-3af9-4bc6-9f77-aa4753d5f1a0`) → Role: `admin` / `org_owner`, Branch Admin.
  - Admin: `qa.admin.clinica@qa.staging.xoftwarex.com` (`usr_300065e0-4d3f-470f-8fce-c11701f5bf58`) → Role: `admin`, Branch Admin.
  - Doctor: `qa.doctor.clinica@qa.staging.xoftwarex.com` (`usr_a0edb6f4-6b57-4a3a-be01-51f09c3ab66d`) → Role: `doctor`, verified PRC license `PRC-0018961`, active schedule Mon–Sun 09:00–22:00.
  - Staff: `qa.staff.clinica@qa.staging.xoftwarex.com` (`usr_b41dfb91-bfd0-4617-aa08-deb743fa1121`) → Role: `staff` (Receptionist).
- **Patient Records:** 25 synthetic patients (`QA-A-0001` .. `QA-A-0025`) with AES-256-GCM encrypted emails, phones, and HMAC blind indexes.
- **Appointments:** 8 slots spanning today (09:30 AM to 09:30 PM, all within 10:00 PM operating limit).
- **Live Queue:**
  - `A001`, `A002`: Completed earlier today.
  - `A003`: In-Consultation in Chair 1 with Dr. Jose Rizal A.
  - `A004`: Called to consultation.
  - `A005`, `A006`: Waiting in lobby (walk-in arrivals).
- **Clinical Encounters & Notes:** Completed encounters with full SOAP clinical notes, tooth records (Tooth 18, 24, 31–41), procedures (Oral Prophylaxis, Light-Cured Composite Resin).
- **Billing & Receipts:** Paid invoices (`INV-QA-A-0001`, `INV-QA-A-0002`) with Cash/Maya receipts and zero remaining balances.

### 3.2 CLINIC B — EXPIRED PRO (`15fba33b-edc5-4112-b139-944f19005790`)
- **Plan & Subscription:** `clinic-pro` (Status: `expired`, ended Oct 17, 2026, outside 14-day grace window, Subscription UUID: `1fe10ba8-b3bd-41b6-b40a-400ebe05e10e`).
- **Operational Capabilities:** `[]` (`0` operational write capabilities, `historical_read_export_only` active).
- **Branch:** `DENTRA QA Clinic B - BGC Center` (`slug: dentra-qa-clinic-b-main`).
- **Workforce Reconciled:**
  - Owner: `qa.owner.clinicb@qa.staging.xoftwarex.com` (`usr_19b0e159-114f-443e-9ffe-9644f10de0ef`) → Role: `admin`.
  - Admin: `qa.admin.clinicb@qa.staging.xoftwarex.com` (`usr_e85f4e8a-df19-48f5-b3d1-0208aac0e24a`) → Role: `admin`.
  - Doctor: `qa.doctor.clinicb@qa.staging.xoftwarex.com` (`usr_3879cd67-a759-44a2-aa39-048c1ced313d`) → Role: `doctor`, verified PRC license `PRC-0018962`.
  - Staff: `qa.staff.clinicb@qa.staging.xoftwarex.com` (`usr_2a8caa66-198e-4020-a7b3-b16ef4e47740`) → Role: `staff`.
- **Historical Data:** 25 historical patients (`QA-B-0001` .. `QA-B-0025`), historical encounters, completed SOAP notes, tooth records, and invoices dated strictly prior to October 17, 2026.
- **Pre-Booked Appointments:** 3 pre-booked appointments for today (booked prior to expiry) in read-only status.
- **Queue Strict Guard:** **ZERO active, waiting, or checked-in queue tickets.**
- **Fail-Closed Write Protection:** Any operational write (`POST/PUT/PATCH/DELETE`) is blocked with HTTP `403` (`{"error":"SUBSCRIPTION_EXPIRED_READ_ONLY"}`).

### 3.3 CLINIC C — ACTIVE STARTER (`04d2d345-7ac6-42da-acc5-07ab2a599f4a`)
- **Plan & Subscription:** `clinic-starter` (Active, valid through Nov 21, 2026, Subscription UUID: `7c2b72ff-2af7-4bb3-8d51-2afb987f71a4`).
- **Operational Capabilities:** `patients`, `appointments`.
- **Gated Modules:** `emr` and `clinic_billing` strictly gated (HTTP `403` `PLAN_UPGRADE_REQUIRED` and navigation items hidden).
- **Branch:** `DENTRA QA Clinic C - Cebu Express` (`slug: dentra-qa-clinic-c-main`).
- **Workforce Reconciled:** 4 personas (Owner, Admin, Doctor, Staff).
- **Patient Records:** 25 synthetic patients (`QA-C-0001` .. `QA-C-0025`).
- **Appointments:** 6 appointment slots extending through 09:30 PM (before 10:00 PM cutoff).
- **Clinical & Financial Gating:** **ZERO clinical encounters, ZERO SOAP notes, ZERO odontograms, ZERO invoices.**

---

## 4. Idempotency & Rollback Guarantees

1. **Idempotency:** Seeder uses `updateOrCreate` on unique constraints (`xoftware_org_id`, `slug`, `chart_number`, `invoice_number`, `queue_code`). Running the seeder multiple times produces zero duplicate rows and zero integrity violations (verified in `ThreeClinicAuthoritativeIntegrationTest`).
2. **Transaction Safety:** Wrapped inside `DB::transaction()`. If any step encounters a failure, all operations roll back atomically.
3. **Rollback Backup:** Complete verified SQL backup exists at `/root/backups/dentra_staging/dentra_staging_pre_seed_clean_20261106_124349.sql`.

