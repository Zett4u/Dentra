# WS1-022 — OP-DEN-03 MySQL Least-Privilege Audit Grants & Triggers

- **Change Request Reference:** `CR-2026-12-17-04` (`OP-DEN-03`)
- **Database:** `dentra_prod` on `dentra_prod_mysql` (`mysql:8.4`, `--log-bin-trust-function-creators=1`)

## 1. Defense-in-Depth Applied After Additive Migrations
1. Executed `2026_12_17_000001_enforce_security_audit_events_append_only_triggers` (`39.52ms`), installing `BEFORE UPDATE` (`trg_security_audit_events_no_update`) and `BEFORE DELETE` (`trg_security_audit_events_no_delete`) with `DEFINER='dentra_prod_user'@'%'` raising `SQLSTATE '45000'` (`AUDIT_IMMUTABLE`).
2. Because `partial_revokes=OFF` in MySQL 8.4 does not support selective `REVOKE UPDATE, DELETE` against escaped schema wildcard `dentra\_prod.*`, executed the 89-statement least-privilege transition (mirroring WS2 `WS2-074`):
   - Granted `ALL PRIVILEGES` per table to `'dentra_prod_user'@'%'` across all `85` non-audit base tables.
   - Granted strictly `SELECT, INSERT, REFERENCES, INDEX, TRIGGER ON dentra_prod.security_audit_events TO 'dentra_prod_user'@'%'` (preserving `TRIGGER` so `DEFINER='dentra_prod_user'@'%'` triggers execute without privilege errors, while withholding `UPDATE`, `DELETE`, `ALTER`, and `DROP`).
   - Revoked `ALL PRIVILEGES ON dentra\_prod.*` and granted schema subset `SELECT, INSERT, CREATE, REFERENCES, INDEX, CREATE TEMPORARY TABLES, LOCK TABLES, CREATE VIEW, SHOW VIEW, CREATE ROUTINE, ALTER ROUTINE, EVENT ON dentra\_prod.*`.
   - Executed `FLUSH PRIVILEGES`.

## 2. Live Verification Evidence (Non-Destructive Against `id=1`)
- `SHOW GRANTS FOR 'dentra_prod_user'@'%'`: `88` grant lines (`85` per-table `ALL PRIVILEGES`, `1` `security_audit_events` restricted grant, `1` non-update/delete schema grant, `1` `USAGE`).
- **Application DB User (`dentra_prod_user`):**
  - `UPDATE security_audit_events ...` -> failed `ERROR 1142 (42000): UPDATE command denied ... for table 'security_audit_events'`
  - `DELETE FROM security_audit_events ...` -> failed `ERROR 1142 (42000): DELETE command denied ... for table 'security_audit_events'`
- **MySQL `root` (Triggers Layer):**
  - `UPDATE security_audit_events SET action='tampered' WHERE id=1` -> failed `ERROR 1644 (45000): AUDIT_IMMUTABLE: security_audit_events rows are append-only and cannot be updated`
  - `DELETE FROM security_audit_events WHERE id=1` -> failed `ERROR 1644 (45000): AUDIT_IMMUTABLE: security_audit_events rows are append-only and cannot be deleted`
- **Laravel Eloquent Model Layer (`SecurityAuditEvent::booted()`):**
  - `SecurityAuditEvent::findOrFail(1)->update(['action' => 'tampered'])` -> threw `DomainException` (`AUDIT_IMMUTABLE`)
  - `SecurityAuditEvent::findOrFail(1)->delete()` -> threw `DomainException` (`AUDIT_IMMUTABLE`)
- **Data Integrity Check:** `security_audit_events` preserved exact `4` original rows (`id` `1..4`, `auth.local_login.failed`), zero synthetic rows added or modified.
