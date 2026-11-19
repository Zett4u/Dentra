# 11 — Stage 7 Performance, Bundle & Query Sargability Report

**Project:** DENTRA V2 Clinical Platform (`/home/zendrick/projects/Clinic`, WS1)  
**Measured By:** `s7-qa-browser` (Stage 7 Wave 3 QA & Performance Verification Engineer)  
**Measurement Date:** `2026-11-18`  
**Toolchain:** Vite `7.3.8`, PHP `8.2.35`, Laravel `12.70.2`, MySQL `8.4.11` (`dentra-s0-mysql`), Redis `7.4.11`

---

## 1. Vite Production Bundle & Code-Splitting Breakdown

Command: `PATH=/home/zendrick/.local/bin:$PATH ./node_modules/.bin/vite build`  
Result: **Exit `0` in `8.00s`**, **`912` modules transformed**, **`69` emitted JS/CSS assets**, **`0` Rollup chunk-size warnings (`> 500 kB`)**.

| Chunk / Asset | Raw Size | Gzip Size | Role / Notes |
| :--- | :---: | :---: | :--- |
| **`app-COk-jUB1.js`** | `394.12 kB` | `125.82 kB` | Main React + Inertia entry bundle (`-78.30%` vs pre-Stage-6 `1,816.34 kB` monolith) |
| **`app-DL0pwzId.css`** | `253.13 kB` | `~42 kB` | Unified Tailwind v4 + clinical theme CSS (`-16.1 kB` leaner vs Stage 6 `269.24 kB`) |
| **`ClinicCalendar-Dvw0xQzQ.js`** | `318.01 kB` | `88.69 kB` | Lazy-loaded FullCalendar module (loaded only on `/app/calendar`) |
| **`Workspace-B8vZocNe.js`** | `168.74 kB` | `35.32 kB` | Lazy-loaded Chairside Clinical Encounter Workspace |
| **`RegistryShell-_OfA1ClY.js`** | `87.66 kB` | `18.81 kB` | Lazy-loaded Patient Directory & Registry Shell |
| **`Monitoring-BZtqFEx9.js`** | `71.83 kB` | `13.10 kB` | Lazy-loaded Platform Monitoring Control Center |
| **`CommandCenter-ClUzHBA_.js`** | `62.10 kB` | `11.92 kB` | Lazy-loaded Doctor Command Center (DCC) |
| **`LoginNotice-6tETO5rF.js`** | `29.64 kB` | `8.24 kB` | Redesigned Public Gateway & Workforce Sign-In page |
| **`AppShellLayout-D8BzoXQe.js`** | `24.83 kB` | `7.47 kB` | Shared authenticated shell (lazy shared chunk; never loaded on public routes) |
| **`PublicSiteLayout-BUVNGASW.js`** | `12.47 kB` | `3.30 kB` | New shared public gateway/portal layout (`~3.3 kB` gzip) |
| **`PublicDisplay-BhLah9Gv.js`** | `12.30 kB` | `3.62 kB` | Zero-PHI Waiting Room TV display |
| **`PatientConfirmation-BkOMGbEE.js`** | `9.61 kB` | `2.82 kB` | Public patient appointment confirmation portal |
| **`ResetPassword-8NNnvPcr.js`** | `8.86 kB` | `2.58 kB` | Workforce password reset page |
| **`Modal-DLkGR1QC.js`** | `5.34 kB` | `2.06 kB` | New Stage 7 shared accessible `<Modal>` & `<ConfirmModal>` primitive |

**Public Route Isolation Win:** Unauthenticated visitors on `/login`, `/reset-password/*`, and `/confirm-appointment` never download `AppShellLayout`, `ClinicCalendar`, `Workspace`, `CommandCenter`, `RegistryShell`, or any `Platform/*` chunks.

---

## 2. Database Query Sargability & Transaction Queue Integrity (`BE-DB-P2-05`, `BE-DB-P2-06`)

### 2.1 `whereDate()` Non-Sargable Query Elimination Audit
- **Stage 7 Phase B Baseline:** `17` remaining `whereDate()` calls across `8` backend files (`QueueTicket`, `WalkInIntake`, `Appointment`, `LegacyMigrationService`, `DoctorStatusService`, `DentistAvailabilityService`, `PatientDoctorAssignmentService`, `AppointmentCalendarController`, `FrontendFoundationController`), disabling MySQL composite B-Tree index seeks on `DATE` columns (`appointment_day`, `queue_date`, `arrival_day`).
- **Stage 7 Wave 3 Verified Count (`grep -rn "whereDate(" app/`):** **`0` occurrences remaining (`100%` eliminated).**
- **Branch Timezone Accuracy:** `FrontendFoundationController::updateBranch()` now evaluates branch-deactivation checks against `$branch->getTimezone()` rather than UTC `now()->toDateString()`.

### 2.2 Queue Commit Safety (`config/queue.php`)
- Verified `'after_commit' => true` enabled on active queue connections (`database`, `redis`), closing `BE-DB-P2-06` (`S6-P2-12`) so workers never pop jobs dispatched inside uncommitted `DB::transaction()` blocks.

### 2.3 Security Audit Bypass Elimination
- Verified `grep -rn "SecurityAuditEvent::create" app/` returns **only `1` occurrence** — inside [`app/Services/Audit/SecurityAuditService.php:123`](file:///home/zendrick/projects/Clinic/app/Services/Audit/SecurityAuditService.php#L123) (`0` direct model bypasses remaining across the entire codebase).

---

## 3. HTTP Endpoint Latency & Page Load Timings (Local Docker Runtime)

Measured directly against `http://127.0.0.1:8000` (`dentra-web` local container, single-worker PHP CLI server):

| Endpoint | HTTP Status | Observed Latency (`curl` / Playwright) | Payload Size | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **`GET /health`** | `200` | `0.841s` (`121ms` warm Playwright request) | `212 B` | DB + Migrations + Cache/Queue verified; no `environment` leak |
| **`GET /favicon.ico`** | `200` | `0.022s` | `366 B` | Valid binary ICO served cleanly |
| **`GET /login`** | `200` | `0.195s` HTML / `1.2s–1.6s` full Chromium `networkidle` | `2,269 B` HTML | Zero console/network errors across all 5 viewports |
| **`GET /reset-password/test-stage7-token`** | `200` | `0.282s` HTML / `0.9s–1.4s` full Chromium `networkidle` | `2,133 B` HTML | Compact `PublicSiteLayout` |
| **`GET /confirm-appointment?token=invalid-stage7-token`** | `200` | `0.078s` HTML / `0.8s–1.2s` full Chromium `networkidle` | `2,337 B` HTML | Fast token lookup + generic fallback |
| **`GET https://clinicstaging.xoftwarex.com/health`** | `200` (`HTTP/2`) | Live read-only probe succeeded | JSON | Full security headers verified (`CSP`, `HSTS`, `nosniff`, `Permissions-Policy`) |

---

## 4. Real-Time SSE & Connection Resource Leak Verification (`FE-UX-08`, `SEC-S7-P1-08`)

1. **Client-Side SSE Leak Remediation (`FE-UX-08`):**
   - [`useRealtimeCalendar.ts`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/hooks/useRealtimeCalendar.ts): Closes failed `EventSource` before activating fallback polling, passes `branch_id` query context, and removes `connectionStatus` from the effect dependency array to prevent listener/connection churn.
   - [`useClinicRealtime.ts`](file:///home/zendrick/projects/Clinic/resources/js/hooks/useClinicRealtime.ts): Stores callbacks in stable refs (`useRef`) and clears prior `reconnectTimer` before scheduling reconnects.
2. **Server-Side SSE Budget & Re-Auth (`SEC-S7-P1-08`):**
   - [`SseStreamController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/SseStreamController.php): Enforces active user/tenant/membership (`revoked_at === null`), blocks platform operators, enforces a per-user concurrent stream cap (`4`, returning `503 STREAM_CAPACITY`), adds `Cache-Control: no-store, private` + `throttle:30,1`, and periodically re-verifies membership inside the stream loop (`auth_revoked`).
   - Verified by `RealtimeSubscriptionSyncTest` (`12/12` pass) and live Playwright E2E (`integrated_patient_journey.spec.ts` `5.3s`, `legacy_button_interaction_parity.spec.ts` `15.4s`).
