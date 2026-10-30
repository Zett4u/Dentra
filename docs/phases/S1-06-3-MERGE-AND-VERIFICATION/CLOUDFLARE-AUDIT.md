# S1-06.3 Merge & Verification — Cloudflare & Edge Proxy Audit

## 1. Edge Proxy Compliance

1. **HTTP Methods & Payloads:**
   - `PATCH /app/patients/{patient}` is properly forwarded by edge proxies with intact request bodies.
   - Payloads are bounded and validated against strict allowlists.
2. **Cache-Control Enforcements:**
   - All profile view and edit responses enforce:
     ```http
     Cache-Control: no-store, no-cache, must-revalidate, private
     Pragma: no-cache
     Expires: 0
     ```
   - Prevents intermediate proxies or browser history from caching sensitive decrypted demographic details.
3. **Security Headers:**
   - ASVS 5.0 L2 headers (`X-Frame-Options`, `X-Content-Type-Options`, `Content-Security-Policy`) enforced across all endpoints.
