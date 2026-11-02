# XOFTWARE X & DENTRA V2 INTEGRATION DEPENDENCIES
## Master Technical Architecture & Cross-System Interface Contract

**Document ID:** `docs/migration/XOFTWARE-X-DENTRA-INTEGRATION-DEPENDENCIES.md`  
**Control Plane Repository:** `/home/zendrick/projects/Xoftware_X` (`feat/platform-completion-terms-catalog-sync`)  
**Clinic Workload Repository:** `/home/zendrick/projects/Clinic` (`feature/s1-09-1-clinical-workspace-encounters`)  
**Audit Date:** 2026-11-02  
**Status:** Living Multi-System Integration Contract (Audited, Grounded & Multi-Tenant Verified)  

---

## 1. System Topology & Separation of Concerns

Xoftware X and DENTRA V2 operate as decoupled, independently deployable Laravel 12 applications with strict architectural boundaries:
- **Xoftware X (SaaS Control Plane):** Manages organization accounts, billing subscriptions, global licenses, tenant provisioning, and platform analytics.
- **DENTRA V2 (Clinic Management Workload):** Manages clinical operations, patient PHI, appointment calendars, reception queues, doctor workspaces, and clinic-level billing.

```mermaid
flowchart LR
    subgraph CP ["Xoftware X (Control Plane)"]
        X_AUTH["Laravel Passport OAuth2/OIDC"]
        X_BILL["Stripe / Global Subscriptions"]
        X_WH["Webhook Dispatcher"]
        X_MON["Platform Telemetry Monitor"]
    end

    subgraph SEC ["Cryptographic Boundary (mTLS / HMAC-SHA256)"]
        KEY["API Keys: xwx_live_*\nSignatures: HMAC-SHA256\nReplay Window: 300s"]
    end

    subgraph WL ["DENTRA V2 (Clinic Workload)"]
        D_WH["Webhook Ingestion Engine"]
        D_TENANT["Tenant Enclave & Scoping"]
        D_PHI["AES-256-GCM Encrypted PHI"]
        D_QUEUE["Live DCC & Reception Queue"]
        D_METRICS["Usage & Seat Telemetry"]
    end

    X_WH -->|Signed Webhooks| D_WH
    D_METRICS -->|Seat Telemetry| X_MON
    X_AUTH -.->|OIDC / SSO Tokens| D_TENANT

    style CP fill:#ede9fe,stroke:#7c3aed,stroke-width:2px
    style SEC fill:#fef3c7,stroke:#d97706,stroke-width:2px
    style WL fill:#dbeafe,stroke:#2563eb,stroke-width:2px
```

---

## 2. Authentication & Identity Synchronization

### 2.1 API Key Specification
- Internal communications between Xoftware X and DENTRA V2 utilize cryptographically secure, high-entropy API keys.
- **Prefix Format:**
  - Production: `xwx_live_[a-zA-Z0-9]{48}`
  - Staging / Testing: `xwx_test_[a-zA-Z0-9]{48}`
- **Verification Rule:** Constant-time string comparison (`hash_equals`) against SHA-256 hashed keys stored in the database. Raw keys are never stored in plaintext.

### 2.2 SSO & Multi-Tenant Context Propagation
When staff or clinic owners navigate from Xoftware X into DENTRA V2:
- An OpenID Connect (OIDC) / signed JWT assertion is issued by Xoftware X Passport server.
- **Required Claims:**
  - `iss`: `https://xoftwarex.com` (or staging equivalent)
  - `sub`: Global User UUID
  - `tenant_id`: Unique Clinic Tenant UUID (strictly matches `tenants.id` in DENTRA V2)
  - `roles`: `['tenant_admin']` or `['doctor', 'staff']`
  - `exp`: Short-lived (maximum 15 minutes TTL)
- DENTRA V2 validates the token against Xoftware X's JWKS endpoint before initializing the tenant session context (`TenantContext::set(...)`).

---

## 3. Webhook Event Bus Contract

### 3.1 Cryptographic Signature & Replay Protection
All webhooks emitted from Xoftware X to DENTRA V2 carry the following HTTP headers:

| Header Name | Description | Example |
| :--- | :--- | :--- |
| `X-Xoftware-Signature` | Hex-encoded HMAC-SHA256 signature of `timestamp + '.' + payload` | `a3f5...91c8` |
| `X-Xoftware-Timestamp` | Unix epoch timestamp (seconds) when payload was generated | `1793540000` |
| `X-Xoftware-Event-Id` | Unique UUID for idempotent deduplication | `b8e73431...` |
| `Content-Type` | Strictly JSON | `application/json` |

#### Verification Pipeline (DENTRA V2 `WebhookSecurityService`):
1. **Timestamp Check:** If `|current_time - timestamp| > 300 seconds`, reject with HTTP `400 Bad Request` (Replay Attack Prevention).
2. **Signature Verification:** Compute `expected = hash_hmac('sha256', timestamp . '.' . raw_body, secret)`. Compare with `hash_equals(expected, signature)`. If mismatch, reject with HTTP `401 Unauthorized`.
3. **Idempotency:** Check `X-Xoftware-Event-Id` in `processed_webhook_events`. If exists, return HTTP `200 OK` without reprocessing.

---

## 4. Multi-Tenant Scoping & PHI Containment

1. **Absolute PHI Containment:** DENTRA V2 never transmits clinical SOAP notes, patient diagnoses, odontogram conditions, or medical histories to Xoftware X.
2. **Seat Telemetry Only:** Telemetry reports are restricted to aggregate metrics: active doctor seats, active staff seats, and tenant storage volume.
3. **Multi-Tenant Invariant:** A webhook targeting Tenant A cannot modify Tenant B's subscription, quotas, or user seats.
