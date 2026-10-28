# S1-02 PLAN: Laravel 12 Security Modernization

**Document ID:** PHASE-S1-02-PLAN  
**Date:** 2026-10-28  
**Status:** IMPLEMENTED & VERIFIED  
**Working Repository:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Target Branch:** `modernization/laravel-12`  

---

## 1. Upgrade Roadmap & Phase Execution

```
[Phase A: Preservation]
  ├── Verify clean git status on sprint0/audit-and-foundation
  ├── Create bundle & tarball checkpoints in brain scratch directory
  └── Branch to modernization/laravel-12
         │
[Phase B: Dependency & Compatibility Inspection]
  ├── Audit composer.json, composer.lock, phpunit.xml, config/auth.php
  ├── Baseline composer audit (5 vulnerabilities in laravel/framework v11.57.0)
  ├── Inspect API guard configuration (verify absence of TokenGuard driver)
  └── Check PHP 8.2 & extension compatibility in dentra-s0-php82 container
         │
[Phase C: Framework Modernization]
  ├── Pin composer.json "laravel/framework": "^12.69.0"
  ├── Execute composer update laravel/framework --with-all-dependencies
  └── Lock laravel/framework v12.70.2 and symfony/polyfill-php84
         │
[Phase D: Database Safety Guard Hardening & Test Isolation]
  ├── Launch disposable MySQL 8.4 container with dedicated non-root user dentra_tester
  ├── Apply live PDO verifyConnectedDatabaseInstance() to concurrent_chart_worker.php
  └── Execute all 33 migrations on disposable clinic_v2_testing database
         │
[Phase E: Verification & Regression Testing]
  ├── Re-run composer audit (verify 0 advisories)
  ├── Run Pint test (confirm baseline 74 issues, 0 new style violations)
  ├── Run full 176 PHPUnit tests (assert zero regressions)
  └── Validate route list and bootstrap stability
         │
[Phase F & G: Documentation, Gate Review & Clean Handoff]
  ├── Produce 10 Flexzone-style audit files
  ├── Update STACK-MODERNIZATION-ADR.md & DEPENDENCY-SECURITY-REGISTER.md
  └── Submit Gate Decision PASS for human review
```

---

## 2. Technical Risk Matrix & Mitigation Strategy

| Risk Category | Potential Impact | Likelihood | Mitigation Strategy |
|---|---|---|---|
| **Breaking API Changes in Laravel 12** | Application bootstrap crash or Eloquent failure | Low | Thorough review of Laravel 12 upgrade guide; test suite execution against full codebase |
| **Dependency Resolution Conflict** | Composer update fails or forces unintended major upgrades | Low | Dry-run validation prior to update; bounded constraint `^12.69.0` preventing Laravel 13 pull |
| **Test Database Corruption** | Accidental migration/wipe against development or reference database | Extreme | Over-the-wire PDO verification (`SELECT DATABASE()`, `CURRENT_USER()`), positive host allowlist, non-root credentials |
| **Worker Process Concurrency Regression** | Chart number duplication under load | Medium | Sub-process guard in `concurrent_chart_worker.php`; 20-process concurrency test validation |
| **Style Drift** | Uncontrolled mass reformatting obscuring git history | Medium | Strict Pint check against documented baseline (74 issues documented; no unrelated edits) |

---

## 3. Rollback Procedure

If any unexpected regression or blocking dependency incompatibility emerges:
1. Discard working tree changes: `git restore . && git clean -fd`
2. Switch back to foundation baseline branch: `git checkout sprint0/audit-and-foundation`
3. Delete modernization branch if needed: `git branch -D modernization/laravel-12`
4. If working tree recovery is required, restore from bundle:
   `git clone pre-s1-02-20261028-094216.bundle /tmp/recovered-clinic`
5. Restore original `composer.lock` to re-lock `laravel/framework: 11.57.0`.
