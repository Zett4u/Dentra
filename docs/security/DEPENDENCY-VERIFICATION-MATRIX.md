# DENTRA — Dependency Verification Matrix (All 21 Dependabot Alerts + Composer Audit)

**Verification Date:** 2026-12-05 (`+08:00`)  
**Repository:** `Zett4u/Dentra`  
**Security Remediation Branch:** `fix/security-remediation-audit` (commit `d4caf6f`)  
**Base Staging Commit:** `5670fb1b93ae63f9e777d2fbe630a03ffadd8cdb`  
**Default Branch (`master` / `origin/master`):** `03cc66b181b1e845865eb53318e527b219b18290`

---

## 1. Lockfile & Installed Dependency Verification

Verified directly in `composer.lock`, `Composer\InstalledVersions` inside `dentra-web`, `composer audit`, and `composer audit --locked`:

| Package | Ownership Chain | `staging` (`5670fb1`) | `fix/security-remediation-audit` (`d4caf6f`) | `composer.lock` Reference | Matches Installed `vendor/`? |
|---|---|---|---|---|---|
| `laravel/framework` | Direct (`^12.69.0` in `composer.json`) | `v12.70.2` | `v12.75.0` | `d47be8ad1a52` | Verified (`v12.75.0`) |
| `symfony/http-foundation` | Transitive (`laravel/framework`, `fruitcake/php-cors`, `symfony/http-kernel`, `symfony/psr-http-message-bridge`) | `v7.4.21` | `v7.4.25` | `1ebfef402856` | Verified (`v7.4.25`) |
| `symfony/http-kernel` | Transitive (`laravel/framework`) | `v7.4.21` | `v7.4.25` | `b510604a5854` | Verified (`v7.4.25`) |
| `symfony/mailer` | Transitive (`laravel/framework`) | `v7.4.19` | `v7.4.24` | `19470de2526c` | Verified (`v7.4.24`) |
| `symfony/routing` | Transitive (`laravel/framework`) | `v7.4.21` | `v7.4.24` | `63fd985c6afe` | Verified (`v7.4.24`) |
| `symfony/yaml` | Transitive dev-only (`laravel/sail v1.68.0`) | `v7.4.20` | `v7.4.25` | `539dd469c254` | Verified (`v7.4.25`) |

- `composer audit`: `No security vulnerability advisories found.` (Exit `0`)
- `composer audit --locked`: `No security vulnerability advisories found.` (Exit `0`)
- `composer validate --no-check-publish --strict`: `./composer.json is valid` (Exit `0`)

---

## 2. Verification of All 21 User-Supplied Vulnerability Findings

All 21 items correspond 1-to-1 with the **21 open Dependabot alerts** (`#1`–`#21`) observed via GitHub API on `Zett4u/Dentra` (monitored on default branch `master` `03cc66b`, where `composer.lock` remains un-upgraded). On `fix/security-remediation-audit`, every single finding satisfies `installed >= first_patched_version`:

| # | GitHub Alert | Package | CVE | GHSA | Severity | Affected Range | First Patched | Installed (`d4caf6f`) | Satisfied? | Evidence & DENTRA Exposure Note |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `#21` | `laravel/framework` | `CVE-2026-142610` | `GHSA-c25c-x5r7-2v5m` | High | `< 12.74.0` | `12.74.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.74.0`)** | **Resolved on branch.** Previously reachable in `numeric` fee rules (`ClinicPackagesServicesController`, `BillingInvoiceController`). Verified via `Validator::make` test in `CodeQLAndDependencySecurityTest`. |
| 2 | `#4` | `laravel/framework` | `CVE-2026-142612` | `GHSA-8h64-cpq2-9h2g` | High | `< 12.74.0` | `12.74.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.74.0`)** | **Resolved on branch.** Previously reachable on JSON endpoints (`/api/*`, Inertia `/app/*`). |
| 3 | `#8` | `laravel/framework` | `CVE-2026-142636` | `GHSA-vfxr-r8f8-gfmp` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Sanctum guard active (`auth:sanctum`); no eager-loaded relation calls `auth('sanctum')`, and framework patch closes vector. |
| 4 | `#17` | `laravel/framework` | `CVE-2026-142624` | `GHSA-f3ph-5p6j-34xr` | Medium | `< 12.72.0` | `12.72.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.72.0`)** | **Resolved on branch.** Previously reachable on `sometimes` validation (`UpdatePatientRequest`, `FrontendFoundationController`). |
| 5 | `#11` | `laravel/framework` | `CVE-2026-142635` | `GHSA-559m-v249-7qw2` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Also mitigated in `bootstrap/app.php` (`trustProxies` driven explicitly by `TRUSTED_PROXIES`, no Forge/Vapor auto-detect). |
| 6 | `#15` | `laravel/framework` | `CVE-2026-142642` | `GHSA-hv67-wfqj-w9xv` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Low exposure (React/Inertia frontend). |
| 7 | `#5` | `laravel/framework` | `CVE-2026-142611` | `GHSA-cq3g-fj94-c8p3` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Previously reachable across array validation rules (`rows.*`, `service_allocations.*`). |
| 8 | `#19` | `laravel/framework` | `CVE-2026-142644` | `GHSA-h84h-g58v-xg2h` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** `decimal:2` only appears in model `$casts`, not validator rules. |
| 9 | `#18` | `laravel/framework` | `CVE-2026-142643` | `GHSA-wwq3-m3j5-wv66` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** `exists:` rules also paired with `integer` rule on MySQL. |
| 10 | `#16` | `laravel/framework` | `CVE-2026-142623` | `GHSA-cgwv-q695-mj8g` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Not used (`Illuminate\JsonSchema\Deserializer` absent from `app/` and `routes/`). |
| 11 | `#14` | `laravel/framework` | `CVE-2026-142641` | `GHSA-hxc4-wvjf-r59p` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Previously reachable in `PatientDocumentController` and `ClinicalAttachmentController` (`'file'`). |
| 12 | `#12` | `laravel/framework` | `CVE-2026-142625` | `GHSA-cvfq-f547-rv2g` | Medium | `< 12.72.0` | `12.72.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.72.0`)** | **Resolved on branch.** Previously reachable on `email` validators. |
| 13 | `#9` | `laravel/framework` | `CVE-2026-142634` | `GHSA-6pxv-c29g-cc5h` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Models primarily use explicit `$fillable` allowlists. |
| 14 | `#20` | `laravel/framework` | `CVE-2026-142637` | `GHSA-ch34-gjmh-c4hp` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** `Rule::unique` uses Closure `where(...)` in `ClinicPackagesServicesController`. |
| 15 | `#7` | `laravel/framework` | `CVE-2026-142645` | `GHSA-v5ch-g375-82r6` | Medium | `< 12.72.0` | `12.72.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.72.0`)** | **Resolved on branch.** Reachable in `MedicalDocumentStorageService::generateAuthorizedAccessUrl()`. Verified via signed URL tests. |
| 16 | `#6` | `laravel/framework` | `CVE-2026-142647` | `GHSA-6rv8-qj5v-p8ch` | Medium | `< 12.72.0` | `12.72.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.72.0`)** | **Resolved on branch.** Same signed-URL surface (`api.documents.download`). Verified via `MedicalDocumentSecurityTest` and `CodeQLAndDependencySecurityTest`. |
| 17 | `#13` | `laravel/framework` | `CVE-2026-142638` | `GHSA-9966-43cq-4mpr` | Medium | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Not reachable (`<x-dynamic-component>` absent). |
| 18 | `#10` | `laravel/framework` | `CVE-2026-142626` | `GHSA-5xc4-gpwg-p8wq` | Low | `< 12.73.0` | `12.73.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.73.0`)** | **Resolved on branch.** Not reachable (`Str::markdown` absent in Blade views). |
| 19 | `#1` | `laravel/framework` | `CVE-2026-128083` | `GHSA-63hm-g96r-2m2q` | Low | `< 12.71.0` | `12.71.0` | `v12.75.0` | **Yes (`v12.75.0 >= 12.71.0`)** | **Resolved on branch.** Not reachable (`Concurrency::run` absent). |
| 20 | `#2` | `symfony/routing` | `CVE-2026-118516` | `GHSA-xqw3-x93m-887x` | Medium | `>= 7.0.0, < 7.4.23` | `7.4.23` | `v7.4.24` | **Yes (`v7.4.24 >= 7.4.23`)** | **Resolved on branch.** No `->domain(...)` placeholder routes configured in `routes/`. |
| 21 | `#3` | `symfony/http-kernel` | `CVE-2026-123339` | `GHSA-wg5q-m2ww-f3c9` | Low | `>= 7.0.0, < 7.4.23` | `7.4.23` | `v7.4.25` | **Yes (`v7.4.25 >= 7.4.23`)** | **Resolved on branch.** Inline ESI fragments not enabled; upgraded beyond incomplete-fix follow-up (`CVE-2026-133743`, fixed in `7.4.24`). |

---

## 3. Additional Advisories Identified & Resolved Beyond the 21 Dependabot Alerts

Prior to remediation, `composer audit` flagged **11 additional Symfony PKSA advisories** (unrated in Composer advisory metadata, bringing total advisories from 21 rated to **32 total**). All 11 are resolved cleanly in `fix/security-remediation-audit`:

- `symfony/http-foundation` (`v7.4.21 -> v7.4.25`, patched `<7.4.23`): `CVE-2026-121619`, `CVE-2026-133748`, `CVE-2026-135802`, `CVE-2026-135801`, `CVE-2026-118514` (5/5 resolved).
- `symfony/http-kernel` (`v7.4.21 -> v7.4.25`, patched `<7.4.24`): `CVE-2026-133743` (follow-up fix for #3 `CVE-2026-123339`, resolved).
- `symfony/mailer` (`v7.4.19 -> v7.4.24`, patched `<7.4.24`): `CVE-2026-133751`, `CVE-2026-133755` (**reachable** via `config/mail.php` SMTP port 587 `STARTTLS`, 2/2 resolved).
- `symfony/routing` (`v7.4.21 -> v7.4.24`, patched `<7.4.24`): `CVE-2026-133746`, `CVE-2026-133754` (2/2 resolved).
- `symfony/yaml` (`v7.4.20 -> v7.4.25`, patched `<7.4.23`, dev-only via `laravel/sail`): `CVE-2026-123792` (resolved).

**GitHub State Caveat:** Dependabot alerts `#1`–`#21` on `Zett4u/Dentra` remain **`open`** on GitHub because Dependabot tracks the repository default branch (`master` `03cc66b`), which does not yet contain `d4caf6f`.
