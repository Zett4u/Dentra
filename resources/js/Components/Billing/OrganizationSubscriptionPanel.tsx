import { Link } from '@inertiajs/react';
import { Building2, ExternalLink, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { formatClinicDate, formatClinicDateTime, type ClinicTimezoneSource } from '@/lib/clinicTimezone';

export interface OrganizationSubscriptionDetails {
  plan_code: string;
  plan_name: string | null;
  status: string;
  effective_from: string | null;
  expires_at: string | null;
  grace_period_ends_at: string | null;
  days_remaining: number | null;
  last_synced_at: string | null;
  subscription_version: number | null;
  external_subscription_id: string | null;
  xoftware_org_id: string | null;
  central_portal_url: string | null;
  catalog_plan: {
    currency: string;
    price_monthly: string;
    price_yearly: string;
    billing_period: string;
    source_is_live: boolean;
  } | null;
  quotas: {
    users_used: number;
    users_limit: number | null;
    pending_invitations: number;
    doctors_used: number;
    doctors_limit: number | null;
    branches_used: number;
    branches_limit: number | null;
    patients_limit: number | null;
  };
}

interface Props {
  subscription: OrganizationSubscriptionDetails;
  tenantName: string;
  timezoneSource: ClinicTimezoneSource;
}

function formatPlanTitle(details: OrganizationSubscriptionDetails): string {
  if (details.plan_name && details.plan_name.trim() !== '') {
    return details.plan_name;
  }
  return details.plan_code
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase()) || 'Plan Unavailable';
}

function getStatusPresentation(status: string): { label: string; tone: StatusTone } {
  const normalized = (status || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  switch (normalized) {
    case 'active':
      return { label: 'Active', tone: 'success' };
    case 'trial':
      return { label: 'Trial', tone: 'info' };
    case 'expiring':
    case 'grace_period':
      return { label: normalized === 'grace_period' ? 'Grace Period' : 'Expiring Soon', tone: 'warning' };
    case 'past_due':
    case 'expired':
    case 'cancelled':
    case 'suspended':
      return {
        label: normalized.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        tone: 'danger',
      };
    default:
      return { label: normalized ? normalized.toUpperCase() : 'Inactive', tone: 'neutral' };
  }
}

function QuotaMeter({
  label,
  used,
  limit,
  helper,
}: {
  label: string;
  used: number;
  limit: number | null;
  helper?: string;
}) {
  const pct = limit && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : null;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-700">{label}</span>
        <span className="font-bold text-slate-900 tabular-nums">
          {limit !== null ? `${used} / ${limit}` : `${used} used`}
        </span>
      </div>
      {pct !== null && (
        <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              pct >= 90 ? 'bg-amber-500' : 'bg-teal-600'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {helper && <div className="text-[11px] text-slate-500">{helper}</div>}
    </div>
  );
}

export function OrganizationSubscriptionPanel({ subscription, tenantName, timezoneSource }: Props) {
  const statusInfo = getStatusPresentation(subscription.status);
  const planTitle = formatPlanTitle(subscription);

  return (
    <section
      data-testid="billing-organization-subscription-panel"
      className="space-y-4"
      aria-label="Organization Subscription and Xoftware X Account"
    >
      {/* Separation Notice + Overview Card */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-700">
              <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Xoftware X SaaS Subscription</span>
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight flex flex-wrap items-center gap-2">
              <span>{planTitle}</span>
              <StatusBadge tone={statusInfo.tone} size="sm" data-testid="org-sub-status-badge">
                {statusInfo.label}
              </StatusBadge>
              {subscription.plan_code && (
                <span className="text-xs font-mono font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                  {subscription.plan_code}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500">
              Organization subscription state for <strong className="text-slate-700">{tenantName}</strong> — managed separately from patient clinical invoices and package contracts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/app/admin/staff"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              <Users className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Team &amp; Seats</span>
            </Link>
            {subscription.central_portal_url && (
              <a
                href={subscription.central_portal_url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="org-sub-central-link"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#122a50] hover:bg-slate-800 text-white text-xs font-bold transition shadow-2xs"
              >
                <span>Open Xoftware X Central</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        {/* Subscription Key Dates & Identifiers */}
        <div className="p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Effective Start Date
            </div>
            <div
              className="mt-1 text-sm font-bold text-slate-900 tabular-nums"
              data-testid="org-sub-effective-from"
            >
              {formatClinicDate(subscription.effective_from, timezoneSource)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Entitlement activation timestamp
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Valid Through / Expiry
            </div>
            <div
              className="mt-1 text-sm font-bold text-slate-900 tabular-nums"
              data-testid="org-sub-expires-at"
            >
              {formatClinicDate(subscription.expires_at, timezoneSource)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {subscription.days_remaining !== null
                ? `${subscription.days_remaining} day${subscription.days_remaining === 1 ? '' : 's'} remaining`
                : 'No fixed expiry date synced'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Published Plan Catalog Rate
            </div>
            <div className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
              {subscription.catalog_plan?.price_monthly
                ? `${subscription.catalog_plan.price_monthly} / mo`
                : 'Billed via Xoftware X'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {subscription.catalog_plan?.price_yearly
                ? `Annual option: ${subscription.catalog_plan.price_yearly}`
                : 'Active cycle managed centrally'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <RefreshCw className="w-3 h-3 text-slate-400" aria-hidden="true" />
              <span>Central Sync Status</span>
            </div>
            <div className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
              {formatClinicDateTime(subscription.last_synced_at, timezoneSource)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
              {subscription.subscription_version ? `Sync v${subscription.subscription_version}` : 'Local entitlement record'}
            </div>
          </div>
        </div>
      </div>

      {/* Two-Column Breakdown: Entitlement Quotas vs Central Billing Scope */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Plan Entitlements &amp; Seat Quotas</h3>
              <p className="text-xs text-slate-500">
                Active usage tracked against your synced tenant entitlements.
              </p>
            </div>
            <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0" aria-hidden="true" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="org-sub-quotas-grid">
            <QuotaMeter
              label="Authorized Staff Seats"
              used={subscription.quotas.users_used}
              limit={subscription.quotas.users_limit}
              helper={
                subscription.quotas.pending_invitations > 0
                  ? `Includes ${subscription.quotas.pending_invitations} pending invite(s)`
                  : 'Active clinic accounts + reserved invites'
              }
            />
            <QuotaMeter
              label="Practitioners / Dentists"
              used={subscription.quotas.doctors_used}
              limit={subscription.quotas.doctors_limit}
              helper="Licensed dentist profiles in this organization"
            />
            <QuotaMeter
              label="Operational Branches"
              used={subscription.quotas.branches_used}
              limit={subscription.quotas.branches_limit}
              helper="Active clinic locations under tenant"
            />
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">Patient Registry Capacity</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {subscription.quotas.patients_limit !== null
                    ? `${subscription.quotas.patients_limit.toLocaleString()} max`
                    : 'Configured by plan'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                Synced entitlement limit across clinic branches
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Central SaaS Billing &amp; Payment History</h3>
              <StatusBadge tone="info" size="sm">Centralized</StatusBadge>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed" data-testid="org-sub-central-billing-note">
              Subscription invoices, payment receipts, card/e-wallet methods, and plan renewals are billed and stored securely in <strong>Xoftware X Central</strong> — separate from patient invoices and clinic package settlements shown in Dentra Billing.
            </p>
            {(subscription.external_subscription_id || subscription.xoftware_org_id || subscription.grace_period_ends_at) && (
              <dl className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 space-y-1.5 text-xs">
                {subscription.external_subscription_id && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500 shrink-0">Subscription Ref</dt>
                    <dd
                      className="font-mono text-[11px] text-slate-800 truncate max-w-[200px]"
                      title={subscription.external_subscription_id}
                    >
                      {subscription.external_subscription_id}
                    </dd>
                  </div>
                )}
                {subscription.xoftware_org_id && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500 shrink-0">Xoftware Org ID</dt>
                    <dd
                      className="font-mono text-[11px] text-slate-800 truncate max-w-[200px]"
                      title={subscription.xoftware_org_id}
                    >
                      {subscription.xoftware_org_id}
                    </dd>
                  </div>
                )}
                {subscription.grace_period_ends_at && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500 shrink-0">Grace Period Ends</dt>
                    <dd className="font-semibold text-amber-700 tabular-nums">
                      {formatClinicDate(subscription.grace_period_ends_at, timezoneSource)}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>No local SaaS payment records stored in clinic database.</span>
            {subscription.central_portal_url && (
              <a
                href={subscription.central_portal_url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1"
              >
                <span>View Central Portal</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
