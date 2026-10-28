# G0 / S1-01 TEST REPORT
**S1-01 Executed & Verified (2026-10-28):**
- **Test Database Safety Guard Unit Suite:**
  - Command: `docker run --rm -v $PWD:/app -w /app dentra-s0-php82 php vendor/bin/phpunit tests/Unit/Security/TestDatabaseSafetyGuardTest.php`
  - Result: **10 passed, 0 failed, 42 assertions (0.08s)**.
  - Verified: approved test hosts (`127.0.0.1`, `localhost`, `::1`, `mysql`, `dentra-s0-mysql`), unknown/unapproved hosts blocked, remote cloud/production hosts blocked, `TEST_DB_ALLOWED_HOSTS` dynamic extension, and prohibited fragments blocked even when in allowed hosts.
- **Full Test Suite (Unit + Feature against isolated MySQL 8.4):**
  - Command: `docker run --rm --network dentra-s0 -v $PWD:/app -w /app -e DB_HOST=dentra-s0-mysql -e DB_PORT=3306 -e DB_USERNAME=root -e DB_PASSWORD=s0test -e DB_DATABASE=clinic_v2_testing dentra-s0-php82 php vendor/bin/phpunit`
  - Result: **172 passed, 0 failed, 714 assertions (26.24s), exit 0**.
  - All tenant isolation, cryptographic, webhook security, and authorization tests verified green against clean MySQL 8.4 instance.
- Coverage gap: clinical domain features (appointments, odontogram, treatment lifecycle) to be built in subsequent Stage 1 sprints.
