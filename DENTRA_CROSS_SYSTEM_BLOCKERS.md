# DENTRA V2 — CROSS-SYSTEM BLOCKERS & GOVERNANCE BOUNDARIES

**Date**: November 6, 2026
**Repository**: `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2 SaaS Clinic)

---

## 1. Resolved WS1 Clinical & Security Items (Zero Internal Blockers)

All WS1 clinic-side engineering items required by the Master Implementation Directive have been implemented and verified inside `/home/zendrick/projects/Clinic`:
- **Staging Health & Entrypoint**: `/up`, `/api/v1/health`, `/api/health`, and `/health` return `200 OK` JSON readiness payloads; `docker/php/entrypoint.sh` automatically clears stale `.composer_installing` locks so PHP-FPM never hangs on container restart.
- **Central OIDC / Satellite Pairing**: `XoftwareOAuthController::resolveTenantAndRole` strictly binds tenants by immutable `xoftware_org_id` (`uuid` / `id`) and never grants local clinical privileges from Central's emitted `clinical_role` alone.
- **Complete Clinical Operations**: Follow-Up Center (`/app/follow-ups`), Interactive 5-Surface Odontogram (`11–48` & `51–85`), Complete Legacy Digital Index Card (`remarks`, `status`, `previous_balance`), Clinic-Selectable Default Chart (`digital_index_card`, `odontogram`, `split`), Billing Hub (`/app/billing`), Audit Logs (`/app/audit-logs`), and `dentra:migrate-legacy` are operational.

---

## 2. External / Governance Boundaries Respecting WS2 & Owner Rules

| Boundary Item | Owner / System | Current Status | Notes |
|---|---|---|---|
| **Real Legacy Patient Data Import into Shared Staging** | Owner Governance Rule (Section 12) | **INTENTIONALLY BLOCKED BY POLICY** | Per Section 12, real Legacy patient PHI must not be imported into general shared staging until explicit owner authorization. `php artisan dentra:migrate-legacy --dry-run` and `--sanitize` are used for staging verification. |
| **Xoftware X Central Commercial Checkout & IdP Accounts** | WS2 (`Xoftware_X`) | **READ-ONLY BOUNDARY PRESERVED** | WS1 has not modified any Xoftware X Central code or created independent Central subscription records. |
| **Production SMTP / Transactional Domain Relay** | Infrastructure / DNS (`clinicstaging.xoftwarex.com`) | **CONFIGURABLE VIA ENV** | `TransactionalEmailService` and `SendClinicTransactionalEmailJob` work with any configured Laravel mailer (`smtp`, `ses`, `postmark`, `resend`, `log`, `array`) and record durable `NotificationDelivery` states. |

