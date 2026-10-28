# DENTRA V2 — Dependency Security Register

**Document ID:** SEC-REG-001  
**Last Updated:** 2026-10-28  
**Audit Status:** CLEAN — ZERO ADVISORIES  
**Framework Version:** `laravel/framework v12.70.2`  

---

## 1. Resolved Advisories Register

| Advisory ID | CVE | Package | Severity | Affected Versions | Fixed In | DENTRA V2 Exposure & Remediation Notes |
|---|---|---|---|---|---|---|
| **PKSA-b41t-wbzk-9q51** | CVE-2026-114509 | `laravel/framework` | Critical | `<12.68.0 \| >=13.0.0,<13.29.0` | `12.70.2` | **TokenGuard Auth Bypass:** Loose equality checks when non-string credentials provided. **Real exposure was ZERO** as DENTRA uses `web` (session) and `sanctum` guards, not `TokenGuard`. Fixed framework-wide in `v12.70.2`. |
| **PKSA-d5tc-s1qs-h781** | CVE-2026-102279 | `laravel/framework` | Low | `<12.69.0 \| >=13.0.0,<13.30.0` | `12.70.2` | **XSS in Debug Page:** Reflected cross-site scripting in error template views. Remediated in framework debug renderer. |
| **PKSA-m5cs-t1y6-qpcs** | NO CVE | `laravel/framework` | Medium | `<12.61.1 \| >=13.0.0,<13.12.0` | `12.70.2` | **Temporary Signed URL Path Confusion:** Path parsing ambiguity when generating and validating signed URLs. Patched in URL generator. |
| **PKSA-3r5d-mb8f-1qw9** | NO CVE | `laravel/framework` | High | `<12.60.0 \| >=13.0.0,<=13.9.0` | `12.70.2` | **CRLF Injection in Default Email Rule:** Improper delimiter sanitization in default regex validator. Patched in validator component. |
| **PKSA-mdq4-51ck-6kdq** | CVE-2026-48019 | `laravel/framework` | Moderate | `<12.60.0` (all 11.x) | `12.70.2` | **CRLF Injection:** Duplicate/upstream advisory for email rule validator. Remediated. |

---

## 2. Active Package Inventory & Security Posture

| Package | Installed Version | Constraint | License | Advisory Status |
|---|---|---|---|---|
| `laravel/framework` | `v12.70.2` | `^12.69.0` | MIT | Clean (0 advisories) |
| `laravel/sanctum` | `v4.3.0` | `^4.3` | MIT | Clean (0 advisories) |
| `laravel/octane` | `v2.5.8` | `^2.5` | MIT | Clean (0 advisories) |
| `laravel/tinker` | `v2.10.1` | `^2.10.1` | MIT | Clean (0 advisories) |
| `nesbot/carbon` | `3.15.1` | `^2.72.6\|^3.8.4` | MIT | Clean (0 advisories) |
| `symfony/*` (7.4 series) | `v7.4.21` | `~7.4.0` | MIT | Clean (0 advisories) |
| `guzzlehttp/guzzle` | `7.16.1` | `^7.8.2` | MIT | Clean (0 advisories) |

---

## 3. Audit Verification Evidence

Executed in local container `dentra-s0-php82`:
```bash
$ composer audit
No security vulnerability advisories found.
Exit code: 0
```
Verified on: 2026-10-28 09:47:04 UTC
