export const inertiaPages = import.meta.glob('../Pages/**/*.tsx');

const ROUTE_PAGE_MAP: Record<string, string> = {
    '/app/staff/dashboard': 'Staff/Dashboard',
    '/app/dcc': 'DCC/CommandCenter',
    '/app/calendar': 'Appointments/Calendar',
    '/app/follow-ups': 'FollowUp/Index',
    '/app/patients': 'Patients/RegistryShell',
    '/app/billing': 'Billing/Index',
    '/app/admin': 'Admin/Dashboard',
    '/app/admin/workforce': 'Admin/Workforce',
    '/app/admin/branches': 'Admin/Branches',
    '/app/admin/packages-services': 'Admin/PackagesServices',
    '/app/admin/reports': 'Admin/Reports',
    '/app/admin/exports': 'Admin/Exports',
    '/app/admin/settings': 'Admin/Preferences',
    '/app/audit-logs': 'Admin/AuditLogs',
    '/app/home': 'Home/Index',
    '/app/more': 'More/Index',
};

const preloadedComponents = new Set<string>();

export function preloadPageComponent(name?: string | null): void {
    if (!name || preloadedComponents.has(name)) {
        return;
    }
    const loader = inertiaPages[`../Pages/${name}.tsx`];
    if (!loader) {
        return;
    }
    preloadedComponents.add(name);
    void loader().catch(() => {
        preloadedComponents.delete(name);
    });
}

export function preloadRouteHref(href?: string | null): void {
    if (!href) {
        return;
    }
    const pathname = href.split('?')[0]?.split('#')[0] || href;
    preloadPageComponent(ROUTE_PAGE_MAP[pathname]);
}
