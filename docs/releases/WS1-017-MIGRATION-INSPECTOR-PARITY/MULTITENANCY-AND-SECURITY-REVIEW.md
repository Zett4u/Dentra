# WS1-017 — Multitenancy & Security Review

## Isolation & Integrity Controls Verified

1. **Fail-Closed Schema Guard Preserved & Tightened:**
   - Adding `appointment_reschedule_requests` to `PERSISTENT_TABLES` updates the catalog honestly without relaxing validation.
   - Any unexpected 87th+ table continues throwing `RuntimeException('Unclassified schema table(s) detected ...')`.
   - Any missing expected table (`< 86` base tables, e.g., unapplied or rolled-back `appointment_reschedule_requests`) now also fails closed with `RuntimeException('Missing expected schema table(s) detected ...')`.

2. **Four Non-Nullable FK Rules + Tenant Ownership:**
   - Every `appointment_reschedule_requests` row must point to an existing `tenant_id`, `branch_id`, `appointment_id`, and `patient_id` (`nullable = false`, catching ID `0` as well as `NULL` / non-existent IDs).
   - `sameTenant = true` guarantees `appointment_reschedule_requests.tenant_id` matches parent `branches.tenant_id`, `appointments.tenant_id`, and `patients.tenant_id`.

3. **Cross-Branch & Cross-Patient Forgery Protection:**
   - Even if an attacker or corrupted snapshot links an `appointment_reschedule_requests` row to a different branch within the **same** tenant (`arr.branch_id != appointments.branch_id`), or a different patient (`arr.patient_id != appointments.patient_id`), `verifyRelationalIntegrity()` rejects it with `RuntimeException`.

4. **Ephemeral Credential Scrubbing Safety:**
   - `appointment_tokens` remains in `EPHEMERAL_TABLES` and is scrubbed cleanly during staging-to-production migration (`0` tokens remain).
   - `appointment_reschedule_requests` retains its historical audit row with `appointment_token_id = NULL` (`nullOnDelete`), leaking zero staging bearer/email tokens while preserving `100%` count parity (`reconciliation.count_parity_verified = true`).

5. **Synthetic Data & PHI Hygiene:**
   - All newly added tests in `DentraFullMigrationEngineeringTest` use synthetic tenant, branch, user, patient, and appointment fixtures. No real patient PHI or secrets are committed or printed.
