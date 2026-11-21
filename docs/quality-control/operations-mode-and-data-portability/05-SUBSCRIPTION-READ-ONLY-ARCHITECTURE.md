# 05 — Subscription Read-Only Architecture

**Domain:** SaaS Lifecycle & Tenant Access Governance  
**Scope:** View-Only Enforcement & Mutation Blocking on Subscription Expiration  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Principles of Subscription Lifecycle

DENTRA V2 strictly adheres to modern SaaS lifecycle and data ownership principles:

1. **Active Subscription:**
   - Full authorized write and operational access according to plan entitlements, seat quotas, and branch assignments.
2. **Subscription Expired / Suspended:**
   - **Zero Data Loss:** Patient clinical records, treatment histories, odontograms, invoices, and audit logs are **NEVER** deleted, hidden, or truncated upon subscription expiration.
   - **Read-Only / View-Only Mode:** Authenticated staff, doctors, and administrators can continue to log in, review patient records, view appointments, and inspect financial transactions.
   - **Mutation Blocking:** Operational writes (creating patients, updating odontograms, scheduling appointments, moving queue tickets, issuing invoices) are strictly blocked server-side.
3. **Guaranteed Data Portability:**
   - Data exports remain 100% accessible to authorized business owners and branch administrators even when expired.
4. **Subscription Restored:**
   - Upon renewal, normal operational write access is immediately reinstated without recreating data or re-entering configurations.

---

## 2. Server-Side Enforcement Middleware

Client-side button disabling is strictly treated as UX guidance; actual protection is enforced server-side via `EnforceOperationalAccess` middleware (`app/Http/Middleware/EnforceOperationalAccess.php`):

```php
// Safe read-only HTTP methods are always permitted
if (in_array($request->method(), ['GET', 'HEAD', 'OPTIONS'], true)) {
    return $next($request);
}

// Whitelisted endpoints (e.g. data export, renewal)
foreach ($this->except as $pattern) {
    if ($request->is($pattern)) {
        return $next($request);
    }
}

$tenantContext = TenantContext::current();
if (! $tenantContext) {
    return $next($request);
}

$effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantContext->getTenantId());
$subState = $effectiveAccess->getSubscriptionState();

if (! $subState->allowsOperationalWrites()) {
    return response()->json([
        'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
        'message' => 'The clinic subscription has expired. Operational writes are blocked in Read-Only Mode. Record viewing and data export remain available.',
        'subscription_state' => $subState->value,
        'can_export' => $effectiveAccess->canExport(),
    ], 403);
}
```

---

## 3. Frontend Expiration Banner (`AppShellLayout.tsx`)

When `subscription_state === 'expired'` or `subscription_state === 'suspended'`, a high-visibility warning banner is rendered persistently across the application header:

```tsx
<div
    role="alert"
    data-testid="banner-subscription-expired"
    className="rounded-2xl border border-rose-300 bg-rose-50/95 p-4 sm:p-5 shadow-sm text-rose-950"
>
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
            <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-rose-200/80 px-2 py-0.5 text-[11px] font-bold tracking-wider uppercase text-rose-900">
                    Read-Only Mode
                </span>
                <span className="text-sm font-bold text-rose-950">
                    Your DENTRA subscription has expired.
                </span>
            </div>
            <p className="text-xs text-rose-800 leading-relaxed">
                Your clinic data is preserved and available in read-only mode. You can review your records and securely download your business data. Contact your subscription administrator or renew your plan to restore normal operations.
            </p>
        </div>

        {canExport && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                    href="/app/admin/exports?scope=business"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-rose-900 border border-rose-200 shadow-2xs hover:bg-rose-100/60 transition-colors"
                >
                    <i className="bi bi-download" aria-hidden="true" />
                    <span>Download Business Data</span>
                </Link>
                <Link
                    href="/app/admin/exports?scope=branch"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-900 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-rose-950 transition-colors"
                >
                    <i className="bi bi-box-arrow-down" aria-hidden="true" />
                    <span>Download Branch Data</span>
                </Link>
            </div>
        )}
    </div>
</div>
```

---

## 4. Verification Evidence

- `test_expired_subscription_blocks_operational_mutations_with_read_only_error`:
  - `GET /app/patients` returns HTTP 200 (view-only confirmed).
  - `POST /app/patients` returns HTTP 403 with `'SUBSCRIPTION_EXPIRED_READ_ONLY'`.
