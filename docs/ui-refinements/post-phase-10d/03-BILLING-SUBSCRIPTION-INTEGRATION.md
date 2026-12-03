# 03 — Billing Organization Subscription (Xoftware X SaaS) Integration

**Controller:** `app/Http/Controllers/Web/BillingInvoiceController.php`  
**Component:** `resources/js/Components/Billing/OrganizationSubscriptionPanel.tsx`  
**Page:** `resources/js/Pages/Billing/Index.tsx`

---

## 1. Architecture & Data Provenance

All organization subscription fields are sourced exclusively from real backend records and services with zero fabricated invoices, payment methods, or fake billing history:

1. **`tenant_subscriptions` (`App\Models\TenantSubscription`):** `plan_code`, `status` (normalized from `SubscriptionState` backed enum or string), `effective_from`, `expires_at`, `grace_period_ends_at`, `last_synced_at`, `subscription_version`, `external_subscription_id`, `entitlements.patients.limit`.
2. **`ClinicAdminWorkspaceService::resolveTenantQuotas($tenantId)`:** Live seat usage and limits (`reserved_seats` / `max_users`, `pending_invitations`, `used_doctors` / `max_doctors`, `used_branches` / `max_branches`).
3. **`XoftwarePricingClient`:** Published plan name, catalog monthly/yearly pricing (explicitly labeled **"Published Plan Catalog Rate"**), and Xoftware X Central base URL (`resolveCentralBaseUrl()`), wrapped in a safe fallback catch if central pricing is unreachable.
4. **`Tenant` (`App\Models\Tenant`):** `xoftware_org_id`.

---

## 2. Role-Based Access Gating

Both backend and frontend enforce strict separation so clinical/reception staff never view SaaS subscription governance details:

- **Backend (`BillingInvoiceController::index()`):** Computes and returns `subscriptionDetails` ONLY when `$role` is in `['org_owner', 'admin']`; all other roles (`branch_admin`, `doctor`, `staff`) receive `subscriptionDetails => null`.
- **Frontend (`Billing/Index.tsx`):** Resolves `sharedProps.tenant?.role ?? effectiveAccess?.role ?? sharedProps.auth?.user?.role ?? ''` (matching `HandleInertiaRequests` shared prop structure, discovered and verified via Playwright browser check) and renders the **Organization Subscription** workspace tab (`data-testid="billing-tab-subscription"`) only for `org_owner` / `admin`.

---

## 3. UI Structure (`OrganizationSubscriptionPanel`)

Switching to **Organization Subscription** displays three clearly separated surfaces while preserving the header `SubscriptionBadge` and Patient Billing tab:

1. **Xoftware X SaaS Subscription Overview:** Plan title, `plan_code`, status badge (`StatusBadge`), tenant separation notice, `Team & Seats` link (`/app/admin/staff`), and `Open Xoftware X Central` link, alongside **Effective Start Date**, **Valid Through / Expiry** (`days_remaining`), **Published Plan Catalog Rate**, and **Central Sync Status** (`last_synced_at` + sync version).
2. **Plan Entitlements & Seat Quotas:** Progress bars and counts for Staff Seats, Practitioners/Dentists, Operational Branches, and Patient Registry Capacity.
3. **Central SaaS Billing & Payment History Notice:** Transparently communicates that SaaS invoices, official receipts, renewal checkouts, and payment methods are hosted centrally in **Xoftware X Central**, displays external references (`external_subscription_id`, `xoftware_org_id`, `grace_period_ends_at`) when present, and never invents local SaaS payment history rows.
