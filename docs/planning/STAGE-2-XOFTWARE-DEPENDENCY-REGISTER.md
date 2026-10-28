# Stage 2: Xoftware Dependency Register (FUTURE, not implemented)

Date 2026-10-28. Xoftware X inspected read-only (branch `feat/platform-completion-terms-catalog-sync`, 152 uncommitted entries: its working tree is not a stable release; **NOT VERIFIED** what is deployed).

## Observed contract surface (source only)
- Discovery: `routes/api.php:117` and `routes/web.php:45-46` serve `/.well-known/openid-configuration`; controller `OidcDiscoveryController.php:18-25`: issuer from `hosting.central_issuer` or `app.url`; `authorization_endpoint /oauth/authorize`, `token_endpoint /oauth/token`, `userinfo /api/v1/oauth/userinfo`, `jwks_uri /.well-known/jwks.json`; `code_challenge_methods_supported` present.
- Satellite: `routes/api.php:41-53` (`satellite.m2m`, bootstrap consume throttled), bootstrap grants (`:128-130`), onboarding provision (`:326`). Passport ^13.8 on Laravel ^12.
- Reference client in Xoftware source: `app/Domains/SatelliteIntegration/Reference/ClinicXSatelliteClient.php`.
- Running containers observed: `xoftware_x_app/web`, `xoftware_x_demo_*`, `xoftware_satellite_ref` (not started by me).

## V2 current state
- `Auth/XoftwareOAuthController.php:31` `exchangeCode` (mock_auth_code bypass already removed per its comment). Gate5 login tests passed in RI-01.1 report, but with `Http::fake` style mocks → **not an integration pass**.
- `WebhookController.php:105-150` still writes `TenantSubscription` status from payload (`subscription.updated`). Must become notification→enqueue→fetch signed assertion before live use.
- `TenantMembership` roles (`org_owner`, `admin`) differ from DENTRA's 5 roles.

## Blockers / prerequisites
| # | Item | Needs |
|---|---|---|
| 1 | Registered dev OIDC client for DENTRA in Xoftware | Xoftware authorization (separate) |
| 2 | JOSE library decision (maintained library, EdDSA Ed25519) | ADR + dependency review |
| 3 | Entitlement endpoint contract `/api/v1/satellite/entitlements/assert` (name from prior docs) | verify in Xoftware source before design |
| 4 | Org UUID ↔ tenant bootstrap grant flow | clinic/owner policy |
| 5 | Suspended/expired clinical read policy, grace period | **clinic decision** (no assumed 14d/72h) |
| 6 | Stage 1 roles finalised so OIDC doesn't invent identity schema | S1-03 |

Stage 1 design rules to avoid rework: keep `external_identities(issuer, subject)` unique mapping; no email auto-link; no auto membership.
Exit evidence for Stage 2 = two running apps + real browser login + tenant-negative tests (v4 §8).
