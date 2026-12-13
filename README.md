# DENTRA V2 Clinical Platform

Multi-tenant dental practice management system (Laravel 12, PHP 8.3, Inertia/React 19, TypeScript, MySQL 8.4, Redis 7, Node 22 SSE).

## Authoritative Endpoints
- **Production App:** `https://clinic.xoftwarex.com`
- **Staging App:** `https://clinicstaging.xoftwarex.com`
- **Central Identity Provider (Xoftware X):** `https://xoftwarex.com` (OIDC callback: `https://clinic.xoftwarex.com/auth/xoftware-callback`)
- **Independent Public Landing Pages:** `https://dentra.xoftwarex.com`, `https://dominguezdental.xoftwarex.com` (hosted separately; do not route through DENTRA app stack)

## Architecture & Security Controls
- **Tenant & Clinical Isolation:** Strict `TenantContext` + `BranchContext` scoping across clinical records, appointments, billing ledgers, exports, private local storage, and SSE channels.
- **Cryptography:** `APP_KEY` plus 10 dedicated per-domain blind-index & column-encryption keys (`EMAIL_ENC_KEY_V1`, `EMAIL_LOOKUP_KEY_V1`, `PHONE_ENC_KEY_V1`, `PHONE_LOOKUP_KEY_V1`, `CLINICAL_ENC_KEY_V1`, `PATIENT_*`). Keep production keys escrowed offline and isolated from staging.
- **Background Runtimes:** Dedicated `worker`, `notification_worker` (`--queue=notifications`), `scheduler`, and multi-stage non-root Node `sse` container running against internal-only `mysql` and `redis` (`FLUSHALL`/`FLUSHDB`/`DEBUG`/`MODULE`/`CONFIG` disabled).
- **External Channels Guardrail:** Real-time SSE, transactional mail (`TransactionalEmailService`), and RFC 8291/8292 Web Push (`WebPushVapidDriver`) are active; unimplemented third-party Gate 5 SMS/Messenger stub drivers fail closed (`NOTIFICATION_ALLOW_STUB_DRIVERS=false`) unless explicitly enabled.

## Verification & CI Gates
```bash
# Backend security & clinical isolation suites (MySQL 8.4 + Redis 7)
php artisan test --env=testing

# Frontend checks & production asset bundle
npm run typecheck
npm test
npm run build
```

CI/CD enforcement: [`.github/workflows/ci.yml`](.github/workflows/ci.yml) and [`.github/workflows/security-gate.yml`](.github/workflows/security-gate.yml).
