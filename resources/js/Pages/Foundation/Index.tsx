import { useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import type { SharedInertiaProps } from '@/types/inertia';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { Button } from '@/Components/ui/Button';
import { InputField, SelectField } from '@/Components/ui/InputField';
import { SearchInput } from '@/Components/ui/SearchInput';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Drawer } from '@/Components/ui/Drawer';
import { AlertBanner } from '@/Components/ui/StateFeedback';

export interface FoundationPageProps extends SharedInertiaProps {
    architecture: {
        adr: string;
        stack: {
            backend: string;
            bridge: string;
            ui: string;
            styling: string;
        };
        tokenStoragePolicy: string;
        sharedPropsPolicy: string;
    };
}

interface DesignComponentSpec {
    id: string;
    component: string;
    purpose: string;
    s106ReuseTarget: string;
    accessibilityContract: string;
}

const COMPONENT_CATALOG: DesignComponentSpec[] = [
    {
        id: 'app-shell',
        component: 'AppShellLayout',
        purpose: 'Enterprise clinic shell with tenant/branch header & capability sidebar',
        s106ReuseTarget: 'Wraps all S1-06 Patient Registry & Profile views',
        accessibilityContract: 'Skip-to-content link, landmark regions, mobile menu aria-expanded',
    },
    {
        id: 'page-header',
        component: 'PageHeader',
        purpose: 'Consistent page heading, eyebrow badge, and primary action bar',
        s106ReuseTarget: 'Patient Registry header & Register New Patient trigger',
        accessibilityContract: 'Single h1 hierarchy with semantic header landmark',
    },
    {
        id: 'search-input',
        component: 'SearchInput',
        purpose: 'Debounced-ready search field with clear button & accessible search role',
        s106ReuseTarget: 'Blind-index patient lookup (chart_number, last_name, mobile)',
        accessibilityContract: 'role="search", explicit label, keyboard-accessible clear control',
    },
    {
        id: 'data-table',
        component: 'DataTable',
        purpose: 'Typed tabular grid with integrated loading, empty, and error states',
        s106ReuseTarget: 'Paginated Patient Registry table & branch assignment list',
        accessibilityContract: 'Table caption, scope="col", keyboard Enter/Space row activation',
    },
    {
        id: 'drawer',
        component: 'Drawer',
        purpose: 'Slide-over dialog for registration forms and quick patient summaries',
        s106ReuseTarget: 'New Patient Registration form & Patient Profile quick-view drawer',
        accessibilityContract: 'role="dialog", aria-modal="true", Escape key handler',
    },
    {
        id: 'input-field',
        component: 'InputField / SelectField',
        purpose: 'Form controls with linked hint and validation alert messages',
        s106ReuseTarget: 'Demographics, guardian link, and emergency contact inputs',
        accessibilityContract: 'htmlFor label binding, aria-invalid, aria-describedby error alert',
    },
];

export default function FoundationIndex({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    architecture,
}: FoundationPageProps) {
    const [searchFilter, setSearchFilter] = useState('');
    const [sampleInput, setSampleInput] = useState('Makati Flagship Chair 01');
    const [sampleSelect, setSampleSelect] = useState('preventive');
    const [showValidationError, setShowValidationError] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);

    const filteredComponents = COMPONENT_CATALOG.filter(
        (item) =>
            item.component.toLowerCase().includes(searchFilter.toLowerCase()) ||
            item.s106ReuseTarget.toLowerCase().includes(searchFilter.toLowerCase())
    );

    const columns: DataTableColumn<DesignComponentSpec>[] = [
        {
            key: 'component',
            header: 'UI Primitive',
            render: (row) => (
                <span className="font-mono text-xs font-semibold text-teal-800">
                    {row.component}
                </span>
            ),
        },
        {
            key: 'purpose',
            header: 'Enterprise Responsibility',
            render: (row) => <span className="text-slate-700">{row.purpose}</span>,
        },
        {
            key: 's106ReuseTarget',
            header: 'S1-06 Reuse Target',
            render: (row) => (
                <span className="font-medium text-slate-900">{row.s106ReuseTarget}</span>
            ),
        },
        {
            key: 'accessibilityContract',
            header: 'Accessibility Contract',
            render: (row) => <span className="text-xs text-slate-600">{row.accessibilityContract}</span>,
        },
    ];

    const permittedCapabilities = Object.entries(capabilities ?? {})
        .filter(([, allowed]) => allowed)
        .map(([cap]) => cap);

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            navigation={navigation}
            activeSection="foundation"
        >
            <Head title="S1-05 Frontend Foundation" />

            <PageHeader
                eyebrow="S1-05 Compatibility Proof of Concept · Non-Clinical Workspace"
                title="DENTRA V2 Frontend Foundation & Design System"
                subtitle="Verified Inertia.js v2 + React 19 + Strict TypeScript + Tailwind CSS v4 + Vite 7 integration operating under authoritative Laravel TenantContext, BranchContext, and CapabilityResolver."
                badge={
                    <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                        {architecture.adr} Adopted
                    </span>
                }
                actions={
                    <>
                        <Button variant="outline" onClick={() => setDrawerOpen(true)}>
                            Inspect Slide-Over Drawer
                        </Button>
                        <Link
                            href="/app/patients-shell"
                            className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
                        >
                            Open S1-06 Patient Registry Shell
                        </Link>
                    </>
                }
            />

            <div className="space-y-6 p-4 sm:p-6 lg:p-8">
                <AlertBanner
                    tone="notice"
                    title="Security & Tenancy Invariant Active (Non-Clinical Proof of Concept)"
                >
                    {architecture.tokenStoragePolicy} {architecture.sharedPropsPolicy}
                </AlertBanner>

                {/* Server Context & Capability Matrix Summary Cards */}
                <section
                    aria-labelledby="server-context-heading"
                    className="grid grid-cols-1 gap-4 md:grid-cols-3"
                >
                    <h2 id="server-context-heading" className="sr-only">
                        Server-Resolved Tenancy and Capabilities
                    </h2>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Verified Stack ({architecture.adr})
                        </p>
                        <dl className="mt-3 space-y-1.5 text-xs text-slate-700">
                            <div className="flex justify-between">
                                <dt className="text-slate-500">Backend:</dt>
                                <dd className="font-semibold text-slate-900">{architecture.stack.backend}</dd>
                            </div>
                            <div className="flex justify-between">
                                <dt className="text-slate-500">Adapter:</dt>
                                <dd className="font-semibold text-slate-900">{architecture.stack.bridge}</dd>
                            </div>
                            <div className="flex justify-between">
                                <dt className="text-slate-500">UI Layer:</dt>
                                <dd className="font-semibold text-slate-900">{architecture.stack.ui}</dd>
                            </div>
                            <div className="flex justify-between">
                                <dt className="text-slate-500">Styling/Bundler:</dt>
                                <dd className="font-semibold text-slate-900">{architecture.stack.styling}</dd>
                            </div>
                        </dl>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Resolved Tenant & Branch Context
                        </p>
                        <dl className="mt-3 space-y-1.5 text-xs text-slate-700">
                            <div className="flex justify-between">
                                <dt className="text-slate-500">Tenant Name:</dt>
                                <dd className="font-semibold text-slate-900">{tenant?.name ?? 'Unresolved'}</dd>
                            </div>
                            <div className="flex justify-between">
                                <dt className="text-slate-500">Active Branch:</dt>
                                <dd className="font-semibold text-slate-900">
                                    {branch?.name ?? 'Tenant-Wide Scope'}
                                </dd>
                            </div>
                            <div className="flex justify-between">
                                <dt className="text-slate-500">Effective Role:</dt>
                                <dd className="font-mono font-semibold text-teal-800">
                                    {tenant?.role ?? 'none'}
                                </dd>
                            </div>
                            <div className="flex justify-between">
                                <dt className="text-slate-500">Timezone / Currency:</dt>
                                <dd className="font-semibold text-slate-900">
                                    {tenant?.timezone} · {tenant?.currency}
                                </dd>
                            </div>
                        </dl>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Permitted Capabilities ({permittedCapabilities.length})
                        </p>
                        <div
                            data-testid="permitted-capabilities-list"
                            className="mt-3 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto"
                        >
                            {permittedCapabilities.map((cap) => (
                                <span
                                    key={cap}
                                    className="inline-flex items-center rounded-md bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-medium text-teal-800 border border-teal-200"
                                >
                                    {cap}
                                </span>
                            ))}
                        </div>
                    </div>
                </section>

                {/* Interactive UI Primitives Sandbox */}
                <section
                    aria-labelledby="primitives-sandbox-heading"
                    className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs space-y-5"
                >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2
                                id="primitives-sandbox-heading"
                                className="text-base font-bold text-slate-900"
                            >
                                Enterprise Dental Design System Primitives
                            </h2>
                            <p className="text-xs text-slate-600">
                                Keyboard-accessible controls with focus-visible rings, ARIA alert bindings,
                                and reduced-motion compliance.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="primary" size="sm">
                                Primary Action
                            </Button>
                            <Button variant="secondary" size="sm">
                                Secondary
                            </Button>
                            <Button variant="outline" size="sm">
                                Outline
                            </Button>
                            <Button variant="danger" size="sm">
                                Danger
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowValidationError((prev) => !prev)}
                            >
                                Toggle Validation Error
                            </Button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <InputField
                            id="sample-operatory-station"
                            label="Operatory Station Label"
                            value={sampleInput}
                            onChange={(e) => setSampleInput(e.target.value)}
                            hint="Non-clinical configuration field demonstrating InputField primitive."
                            error={
                                showValidationError
                                    ? 'Operatory station code conflicts with an active branch chair.'
                                    : undefined
                            }
                            required
                        />
                        <SelectField
                            id="sample-workflow-category"
                            label="Default Appointment Category"
                            value={sampleSelect}
                            onChange={(e) => setSampleSelect(e.target.value)}
                            options={[
                                { value: 'preventive', label: 'Preventive Prophylaxis & Exam' },
                                { value: 'restorative', label: 'Restorative Dentistry' },
                                { value: 'orthodontics', label: 'Orthodontic Consultation' },
                            ]}
                            hint="SelectField primitive with native keyboard accessibility."
                        />
                    </div>
                </section>

                {/* Reusable Component Catalog Table */}
                <section aria-labelledby="component-catalog-heading" className="space-y-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <h2 id="component-catalog-heading" className="text-base font-bold text-slate-900">
                            S1-05 Reusable Component Catalog for S1-06 Patient Registry
                        </h2>
                        <div className="w-full sm:w-80">
                            <SearchInput
                                id="component-catalog-search"
                                label="Filter UI primitives"
                                value={searchFilter}
                                onChange={setSearchFilter}
                                placeholder="Filter primitives by name or S1-06 target..."
                            />
                        </div>
                    </div>

                    <DataTable
                        caption="S1-05 Design System Primitives and S1-06 Reuse Mapping"
                        columns={columns}
                        data={filteredComponents}
                        getRowKey={(row) => row.id}
                        onRowClick={() => setDrawerOpen(true)}
                        footerSummary={`Showing ${filteredComponents.length} of ${COMPONENT_CATALOG.length} reusable S1-05 UI primitives.`}
                    />
                </section>
            </div>

            <Drawer
                isOpen={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                title="Slide-Over Drawer Primitive Verification"
                subtitle="Accessible modal dialog with Escape key close and backdrop dismissal"
                footer={
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => setDrawerOpen(false)}>
                            Close Drawer
                        </Button>
                    </div>
                }
            >
                <div className="space-y-4 text-sm text-slate-700">
                    <p>
                        This slide-over drawer primitive (<code className="font-mono text-xs">Drawer.tsx</code>)
                        is directly reused in the S1-06 Patient Registry shell for both the{' '}
                        <strong>New Patient Registration</strong> workflow and the{' '}
                        <strong>Patient Profile Quick-View</strong> panel.
                    </p>
                    <AlertBanner tone="success" title="Accessibility Verified">
                        Supports <code className="font-mono text-xs">role=&quot;dialog&quot;</code>,{' '}
                        <code className="font-mono text-xs">aria-modal=&quot;true&quot;</code>, and keyboard{' '}
                        <code className="font-mono text-xs">Escape</code> dismissal.
                    </AlertBanner>
                </div>
            </Drawer>
        </AppShellLayout>
    );
}

