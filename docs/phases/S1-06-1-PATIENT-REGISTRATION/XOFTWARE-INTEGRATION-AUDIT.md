# S1-06.1 — Xoftware X Identity & Platform Integration Audit

## 1. Identity & Federation Alignment

- **External Identity Provider:** Xoftware X OAuth / SSO integration.
- **Provider Interface:** `XoftwareOAuthController::exchangeCode()` on `/auth/xoftware-callback`.
- **Identity Invariant (Section 9B):**
  - DENTRA V2 authenticates users via signed JWT / OAuth access tokens issued by Xoftware X.
  - Access tokens are stored exclusively in secure server-side encrypted HTTP-only session cookies.
  - Client-side JavaScript (`localStorage`, `sessionStorage`, Inertia props) NEVER has access to raw OAuth tokens.
  - Verified by Playwright: `localStorage.length === 0` and `sessionStorage.length === 0`.

## 2. Cross-Tenant Isolation Safeguards

- **Tenant Context Mapping:** Xoftware organization claims are validated against active `TenantMembership` records.
- **Role Synchronization:** User roles (`staff`, `doctor`, `admin`, `org_owner`) are evaluated per tenant context via `CapabilityResolverService`.
- **Primary Branch Association:** S1-06.1 binds new patient registrations to the active staff user's branch context (`BranchContext::current()`), maintaining strict physical branch boundaries within multi-branch dental organizations.
- **Reference Repository Isolation:** `/home/zendrick/projects/Xoftware_X` and `/home/zendrick/projects/ProjectClinic - Copy` remained strictly untouched throughout S1-06.1 implementation.
