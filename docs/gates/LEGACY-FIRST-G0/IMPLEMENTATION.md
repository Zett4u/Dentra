# G0 / S1-01 IMPLEMENTATION
**S1-01 Foundation & CI Hardening Implemented:**
- `tests/TestCase.php`: upgraded test database safety guard to strict positive allowlist (`127.0.0.1`, `localhost`, `::1`, `mysql`, `dentra-s0-mysql`, `TEST_DB_ALLOWED_HOSTS`) with defense-in-depth prohibited fragment checks.
- `tests/Unit/Security/TestDatabaseSafetyGuardTest.php`: expanded unit test suite covering approved hosts, unapproved hosts, custom environment variables, and cloud fragment overrides (10/10 passing).
- `phpunit.xml`: explicitly pinned `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_USERNAME=root`, `DB_PASSWORD=""` to prevent silent inheritance from `.env`.
- `.github/workflows/ci.yml`: aligned MySQL service database to `clinic_v2_testing`, prefixed Pint invocation with `php` to handle file permissions, and injected explicit credentials into test step.
- `docs/AI/DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md`: synchronized with full 335-line authoritative master directive.
Files added in G0 governance/planning preserved under `docs/`.
