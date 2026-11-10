# DENTRA V2 — WS1 SECURE SATELLITE PAIRING OPERATOR MANUAL
## Mutual Cryptographic Enrollment, Machine-to-Machine Request Signing, Signed Webhook Reception & Entitlement Synchronization

**Document Version:** 1.0.0-ENTERPRISE  
**Status:** IMPLEMENTED & LOCAL TEST ACCEPTED  
**Cryptographic Standard:** Pure Libsodium Ed25519 (RFC 8032) / RFC 8037 EdDSA + SHA-256  
**Central Authority:** Xoftware X Control Plane  
**Satellite Target:** DENTRA V2 Healthcare SaaS Ecosystem  
**Target Console Route:** `/app/platform/integrations/xoftware`  
**Artisan Provisioning CLI:** `php artisan dentra:platform-operator:create`

---

## 1. Architectural Overview & Security Invariants

The DENTRA Satellite Pairing subsystem implements the approved **Xoftware X ↔ DENTRA Secure Satellite Pairing v1 contract**. It establishes mutual cryptographic identity between distributed DENTRA instances (satellites) and the authoritative Xoftware X control plane (Central).

```
+-------------------------------------------------------------+
|                 Xoftware X Control Plane (Central)          |
|  - Authoritative Entitlement & License Authority            |
|  - Issues Handshake Proof: PAIRED:{dep_uuid}:{pubkey}:{kid} |
|  - Dynamic JWKS Discovery: /.well-known/jwks.json           |
|  - Signs Webhooks & Entitlement Assertions (Ed25519)        |
+-------------------------------------------------------------+
                               |
                               | Pure Libsodium Ed25519 (RFC 8032)
                               | Detached Signatures (64-byte Base64)
                               | Canonical Request Normalization
                               v
+-------------------------------------------------------------+
|                 DENTRA V2 Satellite Deployment              |
|  - Host-Isolated Keypair (Private Key Encrypted at Rest)    |
|  - Inbound Challenge Receiver: /api/v1/integration/challenge |
|  - Platform Operations Console: /app/platform/integrations/xoftware |
|  - Dual Webhook Receiver: HMAC-SHA256 & Ed25519 JWS        |
|  - Fail-Closed TenantSubscription Projection                |
|  - Zero-PHI Isolation Boundary for Platform Operators       |
+-------------------------------------------------------------+
```

### Core Security Guarantees
1. **Asymmetric Key Isolation:** Neither Central nor DENTRA ever transmits private keys. DENTRA generates its own 32-byte Ed25519 seed locally; the private key is immediately encrypted at rest using AES-256-GCM (`Crypt::encryptString`) before persisting in `satellite_pairing_trust`.
2. **Platform Operator Boundary (Zero-PHI Protection):** Platform Operations is strictly segregated from practice roles (`org_owner`, `admin`, `doctor`, `staff`, `billing`). Platform Operators cannot access patient records, charts, SOAP notes, clinical attachments, or billing. Enforced server-side via `EnsurePlatformOperator` middleware.
3. **Mutual Handshake Proof:** During pairing, Central signs a proof over `PAIRED:{deployment_uuid}:{satellite_public_key}:{central_signing_kid}`. DENTRA cryptographically verifies this proof using Central's public key or pinned fingerprint before saving the trust anchor.
4. **Canonical Request Signing:** Outbound machine-to-machine (M2M) requests construct canonical strings (`METHOD\nCANONICAL_TARGET\nTIMESTAMP\nNONCE\nBODY_SHA256_HEX`) with alphabetically sorted query parameters adhering to RFC 3986.
5. **Anti-Replay Nonce Deduplication:** Challenge nonces and M2M requests are checked against an anti-replay cache with a strict 300-second window.
6. **Dual-Key Webhook Security:** Webhooks accept both HMAC-SHA256 (with rotation grace) and detached Ed25519 signatures verified against the paired Central trust anchor.
7. **Sanitized Audit Trail:** Machine-to-machine events log into `satellite_connection_logs` with automatic redaction of keys, tokens, passwords, signatures, and PHI.

---

## 2. Platform Operator Provisioning

Access to the DENTRA Platform Operations console requires an explicitly authorized operator account.

### CLI Provisioning Command
```bash
# Provision a new platform operator securely (prompts for password interactively without command-line exposure)
php artisan dentra:platform-operator:create \
    --email="devops@xoftware.internal" \
    --name="Platform Operations Engineer"

# Or promote an existing user interactively
php artisan dentra:platform-operator:create --email="devops@xoftware.internal"
```

### Server-Side Isolation Invariant
- Table `users`: column `is_platform_operator` (boolean, default false).
- Middleware: `platform.operator` (`EnsurePlatformOperator.php`) guards `/app/platform/*`.
- Clinical Routes: guarded by `tenant.context`, `branch.context`, and `operational.access`. Platform operators without clinical membership receive HTTP 403 `TENANT_MEMBERSHIP_REQUIRED` on clinical routes.

---

## 3. Pairing and Enrollment Runbook

### Step 1: Open the Platform Connection Console
Navigate to:
```
http://<host>/app/platform/integrations/xoftware
```
Navigation link is visible in the sidebar under **Platform Operations → Xoftware X Connection** exclusively for authenticated platform operators.

### Step 2: Generate Pairing Request
1. Click **Generate Pairing Request**.
2. DENTRA executes `sodium_crypto_sign_keypair()`, encrypts the private key, and stores the pending record.
3. The console displays the **DENTRA Deployment UUID**, **Satellite Public Key (Base64)**, **Fingerprint**, and **Single-Use Pairing Code**.
4. Click **Copy Code** to copy the payload.

### Step 3: Complete Mutual Enrollment on Central
#### Option A: Direct API Token Redemption (Automatic Outbound)
1. In Xoftware X Central Admin console (`/admin/deployments/{id}`), generate a pairing token (`tok_sec_...`).
2. Paste the token into the **Single-Use Central Pairing Token** input on DENTRA.
3. Click **Establish Cryptographic Pairing**.
4. DENTRA calls Central `POST /api/v1/satellite/pair`, receives Central's public key and `handshake_proof`, verifies the proof, and establishes trust.

#### Option B: Airgapped / Manual Response Bridge (Restricted Egress)
1. In Central Admin console, submit DENTRA's Satellite Public Key.
2. Central returns the signed handshake response JSON:
   ```json
   {
     "status": "paired",
     "deployment_uuid": "01931350-0000-7000-8000-000000000003",
     "central_identity": {
       "issuer": "https://www.xoftwarex.com",
       "key_id": "central-ed25519-v1",
       "public_key": "MCowBQYDK2VwAyEAH+central...32-byte-base64...",
       "public_key_fingerprint": "ed25519-sha256:d4e5f6a1..."
     },
     "handshake_proof": {
       "payload": "PAIRED:01931350-0000-7000-8000-000000000003:MCowBQYD...:central-ed25519-v1",
       "signature": "MEUCIQDx4..."
     }
   }
   ```
3. Switch pairing mode to **Bridge JSON** on DENTRA.
4. Paste the JSON into the textarea and click **Establish Cryptographic Pairing**.
5. DENTRA verifies Central's signature on `handshake_proof` and commits the trust anchor.

---

## 4. Inbound Challenge Pipeline

Central periodically verifies satellite reachability and private-key ownership via cryptographic challenge pings:

### Endpoint
`POST /api/v1/integration/challenge` (or `/integration/challenge`)

### Inbound Payload Format
```json
{
  "deployment_uuid": "01931350-0000-7000-8000-000000000003",
  "challenge_nonce": "c9a4b87e-32f1-482a-9e23-74b9d0124a91",
  "central_kid": "central-ed25519-v1",
  "central_signature": "MEQCIF6...detached_signature...",
  "timestamp": 1794285120
}
```

### Verification & Response Sequence
1. DENTRA verifies timestamp skew is within ±300 seconds.
2. DENTRA checks the challenge nonce against replay cache.
3. DENTRA verifies Central's signature over plaintext:
   ```text
   CHALLENGE:{deployment_uuid}:{challenge_nonce}
   ```
   using Central's registered public key.
4. DENTRA signs the response message:
   ```text
   RESPONSE:{challenge_nonce}
   ```
   using DENTRA's decrypted local private key.
5. Returns HTTP 200:
   ```json
   {
     "status": "verified",
     "challenge_nonce": "c9a4b87e-32f1-482a-9e23-74b9d0124a91",
     "satellite_signature": "base64_signature...",
     "timestamp": 1794285121
   }
   ```

---

## 5. Mutual Connection Diagnostics (9-Point Suite)

The console provides one-click comprehensive diagnostics (`POST /app/platform/integrations/xoftware/test-connection`).

| Check | Key | Scope | Pass Criteria |
|---|---|---|---|
| **1** | `satellite_keypair` | Local Storage & Crypto | Private key decrypts cleanly and passes self-test signature verification. |
| **2** | `central_identity` | Trust Anchor | Central public key fingerprint matches SHA-256 hash. |
| **3** | `central_reachability` | TLS Transport | Central issuer URL responds to network probe. |
| **4** | `jwks_resolution` | Dynamic Keys | Central JWKS (`/.well-known/jwks.json`) resolves with valid OKP keys. |
| **5** | `m2m_signing` | Normalization | Canonical URI sorting (`ksort`, RFC 3986) conforms to specification. |
| **6** | `inbound_challenge` | Handshake Pipeline | Challenge signature verification and response pipeline verified. |
| **7** | `webhook_ed25519` | Receiver Security | Webhook receiver accepts and validates Ed25519 JWS signatures. |
| **8** | `entitlement_projection` | Gate 0 Licensing | Active local subscription projections evaluated; fail-closed read-only guard active. |
| **9** | `audit_zero_leakage` | Security Audit | Audit and connection logs contain zero unredacted keys, secrets, or PHI. |

> [!NOTE]
> **REACHABLE vs OPERATIONAL:** A gateway returning HTTP 502 Bad Gateway is diagnosed as `REACHABLE = false` and `OPERATIONAL = false`. The console never claims operational health while upstream services fail.

---

## 6. Credential Lifecycle & Emergency Procedures

### Rotating Satellite Keypair
1. From the console, click **Rotate Keypair**.
2. DENTRA provisions a fresh Ed25519 keypair.
3. The previous public key is retained in `metadata.previous_keys` for rotation grace.
4. Update the new public key on Central to complete the rotation cycle.

### Emergency Trust Revocation & Disconnect
1. If satellite host integrity is suspected compromised, click **Revoke Trust**.
2. DENTRA sets `pairing_status = 'revoked'` and purges Central public keys and kid.
3. Inbound signed webhooks and M2M challenges immediately fail closed.
4. The clinic enters safe local reference mode. Existing clinical records remain readable for patient safety; billable writes are blocked.

