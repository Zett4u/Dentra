# DENTRA V2 — S1-03 Controlled Merge, Post-Merge Verification and Legacy-First Handoff: Cloudflare & Edge Audit

**Phase Document ID:** `PHASE-S1-03-MERGE-CLOUDFLARE-AUDIT`  
**Date:** 2026-10-29  
**Author:** Application Security Reviewer, DevSecOps Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Merged Branch:** `sprint0/audit-and-foundation` (`6339dd8`)  

---

## 1. Post-Merge Edge & Header Security Verification

1. **Forged `X-Tenant-ID` Immunity (`ResolveTenantContext`):**
   - Client-supplied `X-Tenant-ID` headers, query parameters, and payload fields are ignored by [`ResolveTenantContext`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/ResolveTenantContext.php).
   - Verified post-merge on `GET /api/tenant` in `ClinicRoleAndCapabilityTest::test_http_endpoints_enforce_forged_header_immunity_and_block_org_admin_clinical_media_bypass`.
2. **Enforced `X-Branch-Id` Validation (`ResolveBranchContext`):**
   - [`routes/api.php`](file:///home/zendrick/projects/Clinic/routes/api.php#L21) enforces `['auth:sanctum', 'tenant.context', 'branch.context']` across the authenticated API group.
   - Cross-tenant branch IDs return `403 INVALID_BRANCH`; unassigned branches for `doctor`/`staff` return `403 BRANCH_ACCESS_DENIED`.
3. **Confidential Clinical Media Edge Cache Prevention (`GET /api/documents/download`):**
   - Enforces valid URL signature, requesting `user_id` match, rejection of organization-admin branch bypass (`$branchCtx->isOrgAdminBypass()`), and `CapabilityResolver` check (`clinical_records.read`, `xrays.view`, or `clinical_records.read_own`).
   - Emits `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, and `X-Content-Type-Options: nosniff` so CDN/reverse-proxy edges never cache confidential clinical media.
4. **S1-06 Patient Registry Edge Cache Requirement:**
   - All upcoming S1-06 Patient Registry endpoints (`/api/v1/patients*` and Inertia patient pages) must inherit the `['auth:sanctum', 'tenant.context', 'branch.context']` (or authenticated web + tenant/branch) middleware stack and emit `Cache-Control: no-store, private` so patient PII/SPI is never cached at proxy edges.
