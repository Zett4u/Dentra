# DENTRA V2 — Module 2.4.1 Redis Fallback & Log Growth Remediation

**Document ID:** `docs/testing/DENTRA_MODULE2_4_1_REDIS_LOGGING_REMEDIATION.md`
**Phase:** Module 2.4.1 — Priority 3
**Date:** `2026-11-25`
**Status:** **IMPLEMENTED AND LOCALLY VERIFIED**

---

## 1. Root Cause Investigation & Evidence Preservation

- **Log Forensic Snapshot Preserved Prior to Rotation:** Captured exact stats & head/tail excerpt of `storage/logs/laravel.log` into scratch archive `laravel_log_153mb_evidence.txt`:
  - Observed file size: **`160,054,532` bytes (`153 MiB`)**, **`1,215,523` total lines**.
  - Breakdown: **`1,042,199` lines (`85.7%`)** were repeating `local.INFO: Redis stream read fallback to MySQL for tenant 1: Class "Redis" not found` from [`RedisStreamService.php:116`](file:///home/zendrick/projects/Clinic/app/Domains/Realtime/Services/RedisStreamService.php#L116).
  - Trigger: Local dev container `dentra-web` (`dentra-s0-php82:latest`) runs without `ext-redis` (`extension_loaded('redis') === false`, `class_exists('Redis') === false`, `class_exists('Predis\Client') === false`), while active SSE clients polling `/api/v1/sse` every `~1s` entered `RedisStreamService::readEventsAfter()`. In contrast, staging [`docker/php/Dockerfile:21`](file:///home/zendrick/projects/Clinic/docker/php/Dockerfile#L21) explicitly installs `redis` via `install-php-extensions pdo_mysql redis ...` on `php:8.3-fpm`.
- **Preserved Log Evidence Before Clearing:** Saved sample & counts cleanly in `laravel_log_153mb_evidence.txt` before resetting local `storage/logs/laravel.log` (`0` bytes).

---

## 3. Correction Applied (`RedisStreamService.php` + New Unit Test)

1. Hardened [`app/Domains/Realtime/Services/RedisStreamService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Realtime/Services/RedisStreamService.php) (`publish` and `readEventsAfter`):
   - **Zero fallback breakage & zero concealed errors:** Both `publish` (`Log::warning`) and `readEventsAfter` (`Log::info`) still fall back immediately to MySQL (`return null`) and genuinely log errors.
   - **Deduplicated Cooldown (`FALLBACK_LOG_COOLDOWN_SECONDS = 300`):** Added `shouldLogFallback()` using both static in-process memory AND non-Redis `file` cache (`Cache::store('file')`) keyed by `sha1("{operation}:{tenantId}:{errorMessage}")`, limiting identical fallback messages across concurrent requests/workers to at most **1 log per 5 minutes per signature** instead of every second.
   - Added `resetFallbackLogThrottle()` for deterministic automated testing.
2. Created [`tests/Feature/Runtime/RedisStreamFallbackLoggingTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Runtime/RedisStreamFallbackLoggingTest.php) verifying repeated Redis failures return `null` cleanly while logging **once** inside the cooldown window.

---

## 4. Verification & Evidence

- **Runtime PHPUnit Suites (`task-64259`, exit `0`):**
  - `RedisStreamFallbackLoggingTest`: `1 passed`
  - `SseReconciliationAuthorityTest`: `2 passed`
  - `ChannelFallbackTest`: `2 passed`
  - `CrashRecoveryTest`: `1 passed`
  - `OutboxConcurrencyTest`: `2 passed`
- **Live Polling Check After Fix & Cleanup:** Observed `storage/logs/laravel.log` during active `/api/v1/sse` traffic + Playwright runs: stayed at **`17K` (`43` lines)** vs prior `153M` (`1,215,523` lines).
- **Remaining Gap:** Local `dentra-s0-php82:latest` container remains a pre-built PHP 8.2 CLI image without `phpredis`; rebuilding local dev image from `docker/php/Dockerfile` (`php:8.3-fpm` + `redis`) is recommended separately if full local Redis streaming is desired (staging `Dockerfile` already includes `redis`).
