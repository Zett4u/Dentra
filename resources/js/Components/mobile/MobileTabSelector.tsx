import { type ReactNode } from 'react';
import { PatientSectionSelector, type PatientSectionItem } from '@/Components/mobile/PatientSectionSelector';

export interface MobileTabItem<T extends string = string> {
    id: T;
    label: string;
    description?: string;
    icon?: ReactNode | string;
    count?: number;
}

interface MobileTabSelectorProps<T extends string> {
    tabs: Array<MobileTabItem<T>>;
    activeId: T;
    onSelect: (id: T) => void;
    /** Two primary tabs shown by default in this exact order (e.g. Overview, Workspace). */
    pinnedIds: T[];
    ariaLabel?: string;
    sheetTitle?: string;
    testIdPrefix?: string;
    patientName?: string;
    chartNumber?: string;
}

const DEFAULT_DESCRIPTIONS: Record<string, string> = {
    overview: 'Patient clinical summary & vital KPIs',
    clinical: 'Treatment ledger, index card & procedures',
    ledger: 'Treatment ledger, index card & procedures',
    timeline: 'Consultation history, SOAP records & timeline',
    history: 'Consultation history, SOAP records & timeline',
    billing: 'Patient invoices, balances & payment records',
    invoices: 'Patient invoices, balances & payment records',
    packages: 'Treatment packages, installments & progress',
    package: 'Treatment packages, installments & progress',
    appointments: 'Scheduled visits & appointment history',
};

const DEFAULT_ICONS: Record<string, string> = {
    overview: 'bi-grid-1x2',
    clinical: 'bi-activity',
    ledger: 'bi-activity',
    timeline: 'bi-clock-history',
    history: 'bi-clock-history',
    billing: 'bi-receipt',
    invoices: 'bi-receipt',
    packages: 'bi-box-seam',
    package: 'bi-box-seam',
    appointments: 'bi-calendar-week',
};

/**
 * Standardized Mobile Navigation for DCC Encounter and Patient Records:
 * - Clean 3-button top strip
 * - Rich BottomSheet with live filter, unified section cards, descriptions, and emerald checkmark
 * - No redundant section category dividers
 */
export function MobileTabSelector<T extends string>({
    tabs,
    activeId,
    onSelect,
    pinnedIds,
    sheetTitle = 'Patient Record',
    testIdPrefix = 'cw-m',
    patientName,
    chartNumber,
}: MobileTabSelectorProps<T>) {
    const sections: Array<PatientSectionItem<T>> = tabs.map((t) => ({
        id: t.id,
        label: t.label,
        description: t.description || DEFAULT_DESCRIPTIONS[t.id] || `${t.label} details`,
        icon: t.icon || DEFAULT_ICONS[t.id] || 'bi-circle',
        count: t.count,
    }));

    const cleanTitle =
        sheetTitle === 'Encounter Sections' || sheetTitle === 'Patient Record Sections'
            ? 'Patient Record'
            : sheetTitle;

    return (
        <PatientSectionSelector
            sections={sections}
            activeId={activeId}
            onSelect={onSelect}
            pinnedIds={pinnedIds}
            patientName={patientName}
            chartNumber={chartNumber}
            title={cleanTitle}
            testIdPrefix={testIdPrefix}
        />
    );
}
