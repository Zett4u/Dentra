# WS1-021 — Cross-Platform Parity (`Xoftware_X @ 89eef47`) & Security Configuration Report

**Comparison Target:** `/home/zendrick/projects/Xoftware_X` (`feat/ws3-002-security-remediation` @ `89eef47bde8bf735458cbbfde7660da3e944933c`, untouched / read-only)  
**DENTRA Release Candidate:** `/home/zendrick/projects/Clinic-ws1-021` (`feat/ws1-021-dentra-production-readiness`)

---

## 1. Cross-Workstream Security & Integration Contract Matrix

| Integration Surface | `Xoftware_X` `WS3-002` Contract | DENTRA `WS1-021` Verification | Status |
| :--- | :--- | :--- | :--- |
| **OIDC PKCE Flow** | Authorization Code with strict `S256` (`code_challenge_method=S256`), secret-less public PKCE supported, confidential client PKCE supported (`9d63c62`) | `XoftwareOAuthController.php` enforces `code_challenge_method=S256` and optional `client_secret` PKCE exchange (`WS1-020` `143fd65`) | **COMPATIBLE** |
| **JWT & JTI Replay Defense** | Asymmetric RS256/ES256/EdDSA JWKS, `aud`, `iss`, `exp`, `nbf`, `iat`, atomic JTI replay guard (`9d63c62`) | `XoftwareJwtValidator.php` restricts `ALLOWED_ALGORITHMS = ['RS256', 'ES256', 'EdDSA']`, rejects `HS256`/`none`, checks strict `iss`, `aud`, `azp`, `exp`/`nbf` (±30s skew), `iat`, and `jti` replay | **COMPATIBLE** |
| **Entitlements & Offline Lease** | `GET /api/v1/satellite/entitlements/lease` with fail-closed org/subscription check (`b988e90`) | `CentralEntitlementClient.php` consumes `/api/v1/satellite/entitlements/lease` validating `token_use`, `x_organization_uuid`, and `x_deployment_uuid`; `DatabaseEntitlementResolver` denies by default without synthetic trial | **COMPATIBLE** |
| **Billing & Maya Vault Safety** | Live billing / Maya Vault kept disabled until Gate 4/Gate C sign-off | `docker-compose.production.yml` sets `BILLING_SELF_SERVICE_ENABLED: ${BILLING_SELF_SERVICE_ENABLED:-false}`, `MAYA_VAULT_ENABLED: ${MAYA_VAULT_ENABLED:-false}`, `XOFTWARE_BILLING_URL: ${XOFTWARE_BILLING_URL:-https://xoftwarex.com}`, `XOFTWARE_INTEGRATION_ENABLED: ${XOFTWARE_INTEGRATION_ENABLED:-false}` | **COMPATIBLE** |
| **Session Encryption** | `WS3-F-INF-01` recommends `SESSION_ENCRYPT=true` | `docker-compose.production.yml` now explicitly sets `SESSION_ENCRYPT: ${SESSION_ENCRYPT:-true}` | **ALIGNED** |
| **Audit Table Immutability** | `Xoftware_X` `audit_events` guarded by Eloquent hooks + SQL `BEFORE UPDATE`/`DELETE` (`e4a39bd`) | DENTRA `security_audit_events` now enforces identical dual-layer protection (`DomainException` + `SIGNAL SQLSTATE '45000'`) | **PARITY_ACHIEVED** |
| **Internal Malware Scanning** | `CR-2026-12-17-03` requires ClamAV fail-closed sidecar before clinical uploads land in prod | `docker-compose.production.yml` declares isolated internal `clamav` (`clamav/clamav:1.4`) on `dentra_prod_backend_net` with `CLAMAV_ENABLED: true` and `CLAMAV_FAIL_CLOSED: true` | **ALIGNED** |

---

## 2. Explicit Deferrals & Cross-Workstream Gates Still Controlled by WS2 / WS3 / Owner

- `XOFTWARE_INTEGRATION_ENABLED` remains `false` in production Compose defaults until WS2 promotes `Xoftware_X` `feat/ws3-002-security-remediation`, Owner completes interactive Google SSO + TOTP MFA on `https://xoftwarex.com`, and joint M2M Ed25519 pairing + E2E Gate C/F verification executes.
- Zero modifications were made inside `/home/zendrick/projects/Xoftware_X`.
