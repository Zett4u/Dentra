# WS1-024 — DENTRA IPv6 WebPush SSRF Remediation (`BLK-SEC-01` / `DENTRA-01`)

**Date:** 2026-12-19  
**Worktree:** `/home/zendrick/projects/Clinic-ws1-023`  
**Branch:** `feat/ws1-023-dentra-security-parity`  
**Base Commit:** `84e738762a45270f0fe3eedb124f9686372e6b93`  
**Code & Test Commit:** `2dea22b73ba15a0bdc5d390f82cfad25e406ae8b` (`2dea22b`)  
**Blocker Status:** **`OPEN — Pending WS3 Verification`** (NOT independently verified closed)

## 1. Root Cause (`WS3-006` `BLK-SEC-01` / `DENTRA-01`)

1. `PushSubscriptionController::isValidPushEndpoint()` (`L323-L369` prior to fix) resolved only IPv4 `A` records via `@gethostbynamel($host)`, omitting `DNS_AAAA` entirely.
2. DNS failures returned `false` and fell through to `return true` (fail-open).
3. IP validation relied on string checks and `filter_var()` without binary `inet_pton()` inspection, missing IPv4-mapped IPv6 (`::ffff:0:0/96`), IPv4-compatible IPv6 (`::/96`), CGNAT (`100.64.0.0/10`), and non-global/special IPv6 prefixes (`fe80::/10`, `fc00::/7`, `ff00::/8`, `64:ff9b::/96`, `2001:db8::/32`, `2002::/16`, `2001::/32`, `3fff::/20`).
4. `WebPushVapidDriver::dispatch()` did not re-validate endpoints or pin resolved IPs at connect time (DNS rebinding / TOCTOU risk).
5. During WS1-024 test execution, `test_19` also exposed a defect in `minishlink/web-push` v11.0.1 interaction: `WebPush::createReport()` only marks HTTP `>= 400` as failed, so HTTP `3xx` responses returned `isSuccess() === true` and made a `3xx` check placed after `if ($report->isSuccess())` unreachable.

## 2. Files Changed

| File | Action | Purpose |
|---|---|---|
| `app/Domains/Notification/Services/PushEndpointSecurityValidator.php` | Added | Reusable fail-closed URL validator, dual-stack `DNS_A`+`DNS_AAAA` resolver, binary `inet_pton()` IPv4/IPv6 filter, and `CURLOPT_RESOLVE` Guzzle options builder. |
| `app/Http/Controllers/Web/PushSubscriptionController.php` | Modified | Delegates `isValidPushEndpoint()` to `PushEndpointSecurityValidator::isValid()` (removes `local`/`testing` `http://localhost` bypass for uniform HTTPS-only enforcement). |
| `app/Domains/Notification/Drivers/WebPushVapidDriver.php` | Modified | Re-validates before dispatch (`push_endpoint_blocked` terminal failure + sanitized log), builds pinned Guzzle client options, and enforces HTTP `3xx` terminal failure **before** checking `$report->isSuccess()`. |
| `tests/Feature/Security/Ws1024WebPushIpv6SsrfTest.php` | Added | Deterministic PHPUnit coverage for all 20 WS1-024 scenarios using injectable DNS resolver and real P-256 ECDH keys via `VAPID::createVapidKeys()`. |

## 3. Security Design & DNS Rebinding Mitigation

- **HTTPS-only URL parsing:** Rejects empty/control-char URLs, non-`https` schemes, embedded credentials (`user`/`pass`), out-of-range ports (`1..65535`, default `443`), malformed brackets, zone IDs (`%`), `..`, `\`, `@`, trailing dots normalized, non-canonical numeric/octal/hex IPv4 encodings, single-label hosts, `localhost`, `localhost.localdomain`, `metadata`, `metadata.google.internal`, `instance-data`, and `.localhost`/`.local`/`.internal`/`.home.arpa`/`.arpa`.
- **Dual-stack fail-closed DNS:** Queries `DNS_A` and `DNS_AAAA` separately. Fails closed on `false`, non-array/malformed records, IP family mismatch, empty result, or **any** prohibited IP (mixed public+private answers rejected).
- **Binary `inet_pton()` IP enforcement:**
  - IPv4 blocks `0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`, `192.0.0/24`, `192.0.2/24`, `192.168/16`, `198.18/15`, `198.51.100/24`, `203.0.113/24`, `224/4`, `240/4`, plus `FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE`.
  - IPv6 unwraps `::ffff:0:0/96` into strict IPv4 checks, blocks `::/96` (unspecified, loopback, IPv4-compatible), enforces global unicast `2000::/3` (blocking `fc00::/7`, `fe80::/10`, `fec0::/10`, `ff00::/8`, `64:ff9b::/96`, `100::/64`), and blocks `2001::/32`, `2001:2::/48`, `2001:10::/28`, `2001:20::/28`, `2001:db8::/32`, `2002::/16`, and `3fff::/20`.
- **Connect-time pinning & redirect defense:**
  - `WebPushVapidDriver::dispatch()` re-resolves and re-validates immediately before invoking the HTTP client. On `DomainException`, logs sanitized warning (`tenant_id`, `push_subscription_id` only), records failure, and returns `ProviderResult::terminalFailure('push_endpoint_blocked')` without invoking the HTTP client.
  - Default `GuzzleHttp\Client` receives `timeout => 10`, `connect_timeout => 5`, `allow_redirects => false`, `http_errors => false`, `verify => true`, `CURLOPT_FOLLOWLOCATION => false`, `CURLOPT_MAXREDIRS => 0`, `CURLOPT_PROTOCOLS => CURLPROTO_HTTPS`, `CURLOPT_REDIR_PROTOCOLS => 0`, and `CURLOPT_RESOLVE => ["{$host}:{$port}:{$ipList}"]` for non-IP-literal hosts (preserving TLS SNI and X.509 hostname verification).
  - HTTP `3xx` responses are checked **before** `$report->isSuccess()` and returned as `ProviderResult::terminalFailure("push_provider_redirect_blocked_http_{$statusCode}")`.

## 4. Verification Evidence

Run in ephemeral Docker (`dentra-app:93864c9044be`, `mysql:8.4` tmpfs, `redis:7-alpine`, `PHP 8.3.37`, `PHPUnit 11.5.56`):

- **Pint (`--test`):** `PASS 4 files` (`PushEndpointSecurityValidator.php`, `PushSubscriptionController.php`, `WebPushVapidDriver.php`, `Ws1024WebPushIpv6SsrfTest.php`).
- **Targeted 7-suite PHPUnit run (`2dea22b`):** **`OK (33 tests, 398 assertions)`**, `0` failures, `0` errors, `0` warnings (`00:30.458`, `66.50 MB`).
  - `tests/Feature/Security/Ws1024WebPushIpv6SsrfTest.php` (6 methods covering scenarios 1–20: valid public IPv4/IPv6, blocked literals/mapped/transition/encoding bypasses, DNS A/AAAA failures, mixed/empty/malformed DNS, DNS rebinding + `CURLOPT_RESOLVE` options, HTTP `302` redirect blocking, legitimate dual-stack/IPv4-only/IPv6-only subscribe & dispatch)
  - `tests/Feature/Security/Ws1023SecurityHardeningTest.php`
  - `tests/Feature/Notification/WebPushNotificationTest.php`
  - `tests/Feature/Runtime/PushSubscriptionTenantIsolationTest.php`
  - `tests/Feature/Runtime/PushPrivacyTest.php`
  - `tests/Feature/Security/ClinicalAttachmentMalwareScanTest.php`
  - `tests/Unit/Deployment/ProductionComposeEncryptionKeysTest.php`
- **Provenance note:** Full 1,286-test DENTRA suite was NOT re-run for this targeted change; prior baseline on `b80daf1`/`93864c9` (`WS1-023`) passed `1,286/1,286`.

## 5. Known Limitations

1. **Injected HTTP clients:** When `ClientInterface::class` is bound in the container or a custom `$httpClientResolver` is passed (used by tests), connect-time IP pinning relies on that caller honoring `$target['resolved_ips']`. No production code binds `ClientInterface::class` globally.
2. **Strict `DNS_AAAA` fail-closed behavior:** If an upstream DNS resolver returns `false` (SERVFAIL/timeout) instead of `[]` (NODATA) for `DNS_AAAA`, valid IPv4-only push hosts will be rejected fail-closed by design.
3. **Immutable container image rebuild:** `dentra-app:93864c9044be` predates `2dea22b`; WS2/release engineering should build a new immutable tag from the accepted commit before staging/production promotion.
4. **No live DNS/network test against real push gateways:** Tests used deterministic DNS resolvers and Guzzle `MockHandler`. `CURLOPT_RESOLVE` syntax was previously verified against libcurl `8.24.0` inside `dentra-app:93864c9044be`.

## 6. Independent WS3 Verification Instructions

1. Check out `feat/ws1-023-dentra-security-parity` at commit `2dea22b73ba15a0bdc5d390f82cfad25e406ae8b` (or branch tip including this doc).
2. Review `git diff 84e7387..2dea22b` across the 4 modified/added files.
3. Run `php vendor/bin/pint --test` on the 4 files and `php vendor/bin/phpunit` on the 7 suites listed in Section 4.
4. Verify in `PushEndpointSecurityValidator.php` and `WebPushVapidDriver.php` that:
   - `DNS_A` and `DNS_AAAA` both fail closed on `false`, empty, malformed, or mixed responses.
   - `::ffff:127.0.0.1`, `::1`, `::`, `fe80::1`, `fd00:ec2::254`, `64:ff9b::127.0.0.1`, `2001:db8::1`, `2002:7f00:1::` are rejected via binary `inet_pton()`.
   - `3xx` check runs before `$report->isSuccess()`.
   - `CURLOPT_RESOLVE` pins resolved IPs with `allow_redirects => false` and `CURLPROTO_HTTPS`.
5. Update `Xoftware_X/docs/security/WS3/WS3-006/03-WS1-DENTRA-CLOSURE.md` (untouched by WS1 per isolation rules) to record WS3's independent closure decision on `BLK-SEC-01`.
