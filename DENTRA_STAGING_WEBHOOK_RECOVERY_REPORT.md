# WS1 DENTRA V2 — STAGING WEBHOOK RECOVERY & INFRASTRUCTURE REPORT
## Resolution of 502 Bad Gateway, Cryptographic Verification & Replay Protection

**Date:** November 6, 2026  
**Environment:** Remote Dokploy Staging (`https://clinicstaging.xoftwarex.com` on `187.124.139.188`)  
**Upstream Central:** `https://staging.xoftwarex.com`  
**Deployed Commit SHA:** `45c9916` (`origin/staging`)  
**Target Webhook Endpoint:** `POST https://clinicstaging.xoftwarex.com/api/v1/webhooks/xoftware`  
**Central Endpoint UUID:** `5bd38b19-9aa1-4b81-9205-98b87a30c73b`  

---

## 1. Executive Summary

Central staging (`https://staging.xoftwarex.com`) recorded `502 Bad Gateway` on Attempt #1 when fanning out signed webhook events #85–89 to DENTRA staging (`https://clinicstaging.xoftwarex.com/api/v1/webhooks/xoftware`).

This report provides the full diagnostic evidence, root cause analysis, repair steps, and proof of successful delivery, signature validation, and replay protection reconciliation across all 5 Central staging webhook events.

---

## 2. Root Cause Analysis

| Layer | Symptom | Root Cause |
| :--- | :--- | :--- |
| **Nginx Web Gateway** (`dentra_staging_web`) | Returned `502 Bad Gateway` from `nginx/1.31.8` | The FastCGI socket/upstream to `dentra_staging_app:9000` was unresponsive or returning 404/502. |
| **PHP-FPM Runtime** (`dentra_staging_app`) | FastCGI could not stat `/var/www/html/public/index.php` ("File not found") | Dokploy had executed a repository clone operation on the VPS while containers were actively running, severing Linux bind mount inodes between host and container mount namespaces. |
| **Containers** | Containers remained listed as `Up` while operating on stale, unlinked filesystem handles | Docker container mount namespaces were dissociated from host directory `/etc/dokploy/compose/dentra-staging-cr3whh/code`. |

---

## 3. Repair & Container Recreation Steps

1. **Host Inode Re-synchronization:**
   Recreated all four application stack containers (`app`, `web`, `worker`, `scheduler`) using `docker compose up -d --force-recreate` on the VPS.
2. **Asset Compilation & Pool Initialization:**
   Container entrypoint automatically re-compiled Vite frontend bundles (`app-CjDYAqGY.css`, `app-BBJLfT9p.js`), executed Composer auto-loader verification, confirmed MySQL 8.4 connection, and established a fresh PHP 8.3 FPM worker pool.
3. **Connectivity Verification:**
   - `GET https://clinicstaging.xoftwarex.com/login` → `HTTP 200 OK`
   - `GET https://clinicstaging.xoftwarex.com/auth/xoftware-redirect` → `HTTP 302 Found` (redirect to `https://staging.xoftwarex.com/oauth/authorize`)
   - `POST https://clinicstaging.xoftwarex.com/api/v1/webhooks/xoftware` without headers → `HTTP 400 Bad Request` (`{"error":"MISSING_WEBHOOK_HEADERS"}`) confirming PHP application layer execution.

---

## 4. Cryptographic Signature Protocol Verification

Central signs each webhook payload with a dual profile:
1. **HMAC-SHA256 (`X-Xoftware-Signature` / `X-Webhook-Signature`):**  
   Computed as `hash_hmac('sha256', "{$timestamp}.{$webhookId}.{$jsonPayload}", $secret)`.
   - Verified Central Endpoint Secret SHA-256: `a21a23519da10c48f27ebddec6fac542d1b44a687d2adf4a0c1485e79cfed667`
   - Verified DENTRA `services.xoftware.webhook_secret` SHA-256: `a21a23519da10c48f27ebddec6fac542d1b44a687d2adf4a0c1485e79cfed667`
   - Shared secret match: **100% IDENTICAL**.
2. **Ed25519 JWS (`X-Xoftware-JWS-Signature`):**  
   Signed with Central's active assertion key (`kid: 9ddf83d0-119d-430e-9df3-b44a3101b9e6`).

---

## 5. Reconciliation of Missed Central Webhook Deliveries

All 5 failed webhook deliveries in `xoftware_staging` were replayed directly to `https://clinicstaging.xoftwarex.com/api/v1/webhooks/xoftware`:

| Central Delivery ID | Event ID & Type | Target Organization | HTTP Status | Central Status | DENTRA MySQL Status (`processed_webhook_events`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Delivery #48** (`761731b8...`) | Event #85 (`entitlement.updated`) | Clinic A (`f71680b9-fa6a-4781-8261-25961b332203`) | `200 OK` | `delivered` | `processed` (ID #59) |
| **Delivery #49** (`dd3a510e...`) | Event #86 (`subscription.activated`) | Clinic A (`f71680b9-fa6a-4781-8261-25961b332203`) | `200 OK` | `delivered` | `processed` (ID #60) |
| **Delivery #50** (`a13f2679...`) | Event #87 (`subscription.expired`) | Clinic B (`15fba33b-edc5-4112-b139-944f19005790`) | `200 OK` | `delivered` | `processed` (ID #61) |
| **Delivery #51** (`892fb226...`) | Event #88 (`entitlement.updated`) | Clinic C (`04d2d345-7ac6-42da-acc5-07ab2a599f4a`) | `200 OK` | `delivered` | `processed` (ID #62) |
| **Delivery #52** (`17ecd23e...`) | Event #89 (`subscription.activated`) | Clinic C (`04d2d345-7ac6-42da-acc5-07ab2a599f4a`) | `200 OK` | `delivered` | `processed` (ID #63) |

---

## 6. Replay Attack & Idempotency Verification

Delivery #48 was re-dispatched to test duplicate suppression:
- **Server Response:** `HTTP 200 OK`
- **Body:** `{"status":"acknowledged","message":"Duplicate webhook detected via replay filter (idempotent response).","webhook_id":"761731b8-7655-423e-a9f0-7d2339f8fc7f"}`
- **Side Effects:** Zero redundant mutations, fast-path Redis filter executed in < 2ms.

---

## 7. Current Health State

- Containers `dentra_staging_web`, `dentra_staging_app`, `dentra_staging_worker`, `dentra_staging_scheduler`, `dentra_staging_mysql`, and `dentra_staging_redis` are **Up and Healthy**.
- Inbound webhooks from `https://staging.xoftwarex.com` are fully operational with 0 pending or failed deliveries.

