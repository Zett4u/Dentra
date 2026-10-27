# GATE 3 — FOUNDATION REMEDIATION ARCHITECTURE

## STATUS: 🔒 LOCKED

This architecture addresses the three required remediation items and one technical debt item identified during the Gate 3 Foundation Audit. It must be implemented and pass an independent re-audit before UI development can begin.

============================================================
## A. EXTERNAL IDENTITY SECURITY (CRITICAL)
============================================================

The `ExternalIdentityService` currently contains an insecure "automatic linking" policy based purely on email (`email_lookup_hmac`). This must be removed. External Identity (OAuth/OIDC) must be treated as a proof-of-identity, not an automatic authorization or account takeover vector.

### Requirements:

1. **Strict Separation of Registration vs. Linking:**
   - If an external identity is presented (e.g., Google login) and the `issuer` + `subject` exist in `external_identities`, the user is authenticated.
   - If the `issuer` + `subject` DO NOT exist, the system must NOT automatically link it to an existing Clinic user just because their email matches.

2. **Explicit Linking Policy:**
   - For an existing Clinic user to link an external provider, they **MUST have an active, authenticated session**.
   - An explicit, user-initiated action must occur to link the account (e.g., clicking "Link Google Account" inside settings).
   - Once the provider verifies the identity, the stable `provider_subject` is stored in `external_identities` against their `user_id`.

3. **No Automatic Backdoor:**
   - If an unauthenticated user attempts to log in via an external provider and their email matches an existing account but no link exists, the system must fail-safe (return an error instructing the user to log in via password first to manually link their account).
   - Email is useful for display and manual lookup, not implicit security binding.

4. **Preserve Extensibility:**
   - Maintain the `ExternalIdentityService` abstraction so that Google, Meta, Apple, or Microsoft can be supported in the future without duplicating business logic. Do NOT implement actual provider adapters yet (no scope creep).

============================================================
## B. PASSWORD CRYPTOGRAPHY (HIGH)
============================================================

The system currently uses the Laravel default `bcrypt` hashing driver. The locked engineering standard strictly mandates `Argon2id`.

### Requirements:

1. **Authoritative Configuration:**
   - Modify `config/hashing.php` (if it exists) or publish/configure it to ensure `Argon2id` is the default driver.
   - Set appropriate memory/time/thread parameters suitable for a clinical system.

2. **Backward Compatibility & Opportunistic Rehash:**
   - The application must continue to verify existing `bcrypt` passwords securely. Laravel handles this natively by detecting if the hash needs a rehash (`Hash::needsRehash()`).
   - Implement logic (typically via Laravel's event listeners or auth pipelines) to opportunistically rehash the password using `Argon2id` upon a successful login.

3. **Strict Fallbacks:**
   - New passwords, password resets, and account activations MUST generate `Argon2id` hashes exclusively.
   - No plaintext passwords or reversible cryptography are permitted.

4. **Testing Coverage:**
   - Add/update tests to prove that a bcrypt user can authenticate successfully and that their password is subsequently upgraded to Argon2id in the database.
   - Prove that a new user is created with an Argon2id hash.

============================================================
## C. OCTANE FOUNDATION (MEDIUM/HIGH)
============================================================

The runtime architecture relies on Laravel Octane for the dedicated SSE runtime (avoiding WebSockets/Reverb). However, `laravel/octane` is missing from the dependency tree.

### Requirements:

1. **Dependency Installation:**
   - Add `laravel/octane` at a version explicitly compatible with the project's locked Laravel 11 version and PHP 8.2+. Do NOT upgrade Laravel as part of this remediation.
   - Do NOT run the interactive `php artisan octane:install` command inside the agent execution. Only configure the foundational dependencies and configuration files.

2. **Configuration & Separation:**
   - Publish the `config/octane.php` configuration.
   - Ensure the architecture still cleanly separates PHP-FPM (for normal REST requests) from Octane (which runs the long-lived SSE streaming endpoints). 
   - Ensure Octane workers are configured to cleanly flush memory and state between requests where necessary.

3. **No Unsafe Static State:**
   - Verify that the SSE controller (`SseStreamController`) handles Octane's persistence model safely (e.g., it does not hold onto cross-request static variables that leak state).

4. **No Reverb / WebSockets:**
   - Maintain the strict "No Reverb" rule.

============================================================
## D. CHART NUMBER DEADLOCK (TECHNICAL DEBT)
============================================================

The audit found a concurrent MySQL gap lock deadlock in `Tests\Feature\Patient\ChartNumberTest` when 20 workers simultaneously attempt to generate a chart number for a tenant that does NOT yet have a sequence row initialized.

### Investigation & Action Plan:

1. **Root Cause Confirmation:**
   - The deadlock occurs because `ChartNumberService` attempts a `firstOrCreate` lock concurrently on a non-existent row, leading to index gap-locking collisions.

2. **Remediation Strategy:**
   - **Initialization Phase:** To prevent this, the `TenantChartSequence` row should be seeded/initialized synchronously at the exact moment a `Tenant` is created (e.g., via a model observer or the Tenant Registration domain service).
   - By ensuring the sequence row exists before the first patient is registered, the normal `SELECT ... FOR UPDATE` path locks an existing sequence row rather than contending on first-use gap creation. The 20-worker concurrency test must demonstrate that this removes the observed initialization deadlock.

3. **Action:**
   - Update the Tenant creation lifecycle to automatically initialize `TenantChartSequence` with `next_value = 1`.
   - The test `ChartNumberTest` should be verified to pass consistently under 20 concurrent workers.

============================================================
## EXPECTED IMPLEMENTATION TRACE (For Gemini Flash)
============================================================

The implementer (Gemini Flash) must:
1. Lock the architecture and proceed to implementation.
2. Refactor `ExternalIdentityService` to strip automatic linking and add explicit `linkAccount` / strict `findIdentity` paths.
3. Update hashing configuration and add an `Authentication` listener for opportunistic Argon2id rehashing.
4. Require `laravel/octane` in composer and publish its configuration.
5. Create a `TenantObserver` (or update existing service) to pre-seed the Chart Sequence row on Tenant creation.
6. Provide an Implementation Report detailing passing tests (including the 20-worker concurrency test) and evidence that NO UI or missing providers were built.
