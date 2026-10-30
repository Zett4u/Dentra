# S1-06.3 — Cloudflare & Edge Proxy Verification Audit

## 1. Edge Security & Proxy Invariants

In production, DENTRA V2 operates behind Cloudflare with strict SSL/TLS, WAF, and edge proxying. This audit verifies that S1-06.3 conforms to edge proxy constraints.

---

## 2. Audit Findings & Edge Invariants

### 2.1 HTTP Methods and Routing
- **Method:** `PATCH /app/patients/{patient}`
- **Edge Routing:** Cloudflare correctly routes `PATCH` requests to origin without dropping payload bodies.
- **Route Model Binding:** Patient ID parameter is bounded and validated by Laravel's route resolver.

### 2.2 Response Headers & Cache Prevention
- **Requirement:** ASVS 5.0 L2 requires that responses containing decrypted patient PII are never cached at edge proxies or intermediate CDN nodes.
- **Header Verification:**
  ```http
  Cache-Control: no-store, no-cache, must-revalidate, private
  Pragma: no-cache
  Expires: 0
  ```
- **Origin Header Check:** `PatientDirectoryController` enforces `Cache-Control: no-store, no-cache, must-revalidate, private` on all JSON responses and Inertia views displaying patient demographic details.

### 2.3 Payload Size and Serialization
- **Payload Verification:** JSON update payloads average < 2 KB, well within Cloudflare standard 100 MB body size limits.
- **Character Encoding:** UTF-8 encoded with proper `Content-Type: application/json; charset=utf-8` headers.

### 2.4 Browser Security Headers
- All HTTP responses include OWASP ASVS browser protection headers:
  - `X-Frame-Options: SAMEORIGIN`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Content-Security-Policy: default-src 'self' ...`
