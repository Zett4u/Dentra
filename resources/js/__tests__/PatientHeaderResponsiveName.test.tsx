import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PersistentPatientHeader } from '@/Pages/Patients/Components/PersistentPatientHeader';
import { EditPatientDrawer } from '@/Pages/Patients/Components/EditPatientDrawer';
import { formatPatientDisplayName, formatDccPatientName, formatDccTypeTime } from '@/lib/formatPatientName';
import type { PatientProfileRecord } from '@/types/inertia';

// Mock Link from @inertiajs/react
vi.mock('@inertiajs/react', () => ({
    Link: ({ children, href, 'data-testid': testId, className }: any) => (
        <a href={href} data-testid={testId} className={className}>
            {children}
        </a>
    ),
}));

describe('formatPatientDisplayName utility', () => {
    it('keeps standard short names intact', () => {
        const res = formatPatientDisplayName('Dela Cruz, Juan', 'Juan', 'Dela Cruz', null, 18);
        expect(res.full).toBe('Dela Cruz, Juan');
        expect(res.short).toBe('Dela Cruz, J.');
        expect(res.isLong).toBe(false);
    });

    it('flags names exceeding maxChars as long and provides Last Name, F. abbreviation', () => {
        const res = formatPatientDisplayName(
            'Delos Santos-Concepcion, Bartholomew',
            'Bartholomew',
            'Delos Santos-Concepcion',
            null,
            18
        );
        expect(res.full).toBe('Delos Santos-Concepcion, Bartholomew');
        expect(res.short).toBe('Delos Santos-Concepcion, B.');
        expect(res.isLong).toBe(true);
    });

    it('formats suffix when present in abbreviation', () => {
        const res = formatPatientDisplayName(
            'Dela Cruz Jr., Bartholomew',
            'Bartholomew',
            'Dela Cruz',
            'Jr.',
            18
        );
        expect(res.short).toBe('Dela Cruz Jr., B.');
        expect(res.isLong).toBe(true);
    });

    it('falls back gracefully when only full name string is provided', () => {
        const res = formatPatientDisplayName('Rizal-Mercado, Jose Protacio', null, null, null, 18);
        expect(res.short).toBe('Rizal-Mercado, J.');
        expect(res.isLong).toBe(true);
    });
});

describe('formatDccPatientName & formatDccTypeTime helpers', () => {
    it('formats full names to uppercase LAST NAME, F. consistently', () => {
        expect(formatDccPatientName('Franchesca Venus Mendoza')).toBe('MENDOZA, F.');
        expect(formatDccPatientName('CJ Villanueva')).toBe('VILLANUEVA, C.');
        expect(formatDccPatientName('Analyn Bautista')).toBe('BAUTISTA, A.');
    });

    it('prefers explicit structured first and last name fields when supplied', () => {
        expect(formatDccPatientName('Juan Dela Cruz', 'Juan', 'Dela Cruz')).toBe('DELA CRUZ, J.');
        expect(formatDccPatientName('MENDOZA, FRANCHESCA VENUS')).toBe('MENDOZA, F.');
    });

    it('handles single-word and empty/missing names safely', () => {
        expect(formatDccPatientName('Madonna')).toBe('MADONNA');
        expect(formatDccPatientName('')).toBe('PATIENT');
        expect(formatDccPatientName(null, null, null)).toBe('PATIENT');
    });

    it('formats DCC scheduling types and times into unified TYPE · TIME strings', () => {
        expect(formatDccTypeTime('fixed_slot', '10:00 AM - 11:00 AM').combined).toBe('FIXED · 10:00 AM–11:00 AM');
        expect(formatDccTypeTime('open_time', 'Open Time (Anytime)').combined).toBe('OPEN TIME · Anytime');
        expect(formatDccTypeTime('walk_in', 'Walk-in (10:15 AM)').combined).toBe('WALK-IN · 10:15 AM');
    });
});

describe('PersistentPatientHeader Component', () => {
    const mockPatient: PatientProfileRecord = {
        id: 1,
        chart_number: 'DEV-0001',
        first_name: 'Juan',
        middle_name: null,
        last_name: 'Dela Cruz',
        suffix: null,
        full_name_formatted: 'Dela Cruz, Juan',
        date_of_birth: '1990-05-15',
        age_years: 36,
        gender: 'Male',
        phone: '+639171234567',
        email: 'dev.patient0@dentra.local',
        address: null,
        emergency_contact_name: null,
        emergency_contact_phone: null,
        intake_source: 'walk_in',
        status: 'active',
        is_pediatric: false,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
        primary_branch: { id: 1, name: 'Makati Flagship Branch', slug: 'makati' },
        branches: [],
        allergies_summary: null,
        medical_alerts_summary: null,
    };

    const mockPermissions = {
        canViewPatients: true,
        canCreatePatient: true,
        canEditPatient: true,
        canEdit: true,
        canDelete: false,
        canAssignDoctor: true,
        canTransferDoctor: true,
        canReleaseDoctor: true,
        canViewMedicalAlerts: true,
        canEditMedicalAlerts: true,
        canBookAppointments: true,
        canManageBilling: true,
        canManagePackages: true,
    };

    it('renders Back button directly next to the patient name (no redundant top toolbar)', () => {
        render(
            <PersistentPatientHeader
                patient={mockPatient}
                permissions={mockPermissions}
                onOpenEditDrawer={vi.fn()}
                onBookAppointment={vi.fn()}
                onDoctorAction={vi.fn()}
            />
        );

        const backBtn = screen.getByTestId('btn-back-to-directory');
        expect(backBtn).toBeInTheDocument();
        expect(backBtn).toHaveAttribute('href', '/app/patients');
        expect(backBtn).toHaveTextContent('Back');

        // Patient name is rendered with correct testid and title
        const nameHeader = screen.getByTestId('patient-profile-name');
        expect(nameHeader).toBeInTheDocument();
        expect(nameHeader).toHaveTextContent('Dela Cruz, Juan');

        // Verify status badge is displayed
        expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    });

    it('renders abbreviated name for mobile when patient name exceeds length threshold', () => {
        const longPatient: PatientProfileRecord = {
            ...mockPatient,
            first_name: 'Bartholomew Maximillian',
            last_name: 'Delos Santos-Concepcion',
            full_name_formatted: 'Delos Santos-Concepcion, Bartholomew Maximillian',
        };

        render(
            <PersistentPatientHeader
                patient={longPatient}
                permissions={mockPermissions}
                onOpenEditDrawer={vi.fn()}
                onBookAppointment={vi.fn()}
                onDoctorAction={vi.fn()}
            />
        );

        const nameHeader = screen.getByTestId('patient-profile-name');
        expect(nameHeader).toBeInTheDocument();
        expect(nameHeader).toHaveAttribute('title', 'Delos Santos-Concepcion, Bartholomew Maximillian');

        // Both short version for mobile and full version for sm: are in DOM
        expect(screen.getByText('Delos Santos-Concepcion, B.')).toBeInTheDocument();
        expect(screen.getByText('Delos Santos-Concepcion, Bartholomew Maximillian')).toBeInTheDocument();
    });

    it('distinguishes active In Chair, Waiting, and Not In Chair states cleanly', () => {
        const { rerender } = render(
            <PersistentPatientHeader
                patient={{
                    ...mockPatient,
                    chair_state: 'in_chair',
                    has_open_visit: true,
                    active_visit_id: 901,
                    today_queue_ticket: { id: 12, queue_code: 'A-001', status: 'current' },
                }}
                permissions={mockPermissions}
                onOpenEditDrawer={vi.fn()}
                onBookAppointment={vi.fn()}
                onDoctorAction={vi.fn()}
            />
        );
        expect(screen.getByText(/In Chair/)).toBeInTheDocument();

        rerender(
            <PersistentPatientHeader
                patient={{
                    ...mockPatient,
                    chair_state: 'waiting',
                    has_open_visit: false,
                    active_visit_id: null,
                    today_queue_ticket: { id: 13, queue_code: 'A-002', status: 'waiting' },
                }}
                permissions={mockPermissions}
                onOpenEditDrawer={vi.fn()}
                onBookAppointment={vi.fn()}
                onDoctorAction={vi.fn()}
            />
        );
        expect(screen.getByText(/Waiting · A-002/)).toBeInTheDocument();
        expect(screen.queryByText(/In Chair/)).not.toBeInTheDocument();

        rerender(
            <PersistentPatientHeader
                patient={{
                    ...mockPatient,
                    chair_state: 'not_in_chair',
                    has_open_visit: false,
                    active_visit_id: null,
                    today_queue_ticket: null,
                }}
                permissions={mockPermissions}
                onOpenEditDrawer={vi.fn()}
                onBookAppointment={vi.fn()}
                onDoctorAction={vi.fn()}
            />
        );
        expect(screen.getByText('Not In Chair')).toBeInTheDocument();
        expect(screen.queryByText(/In Chair ·/)).not.toBeInTheDocument();
    });

    it('renders compact Allergy Alert strip only without redundant medical-precautions block', () => {
        render(
            <PersistentPatientHeader
                patient={{
                    ...mockPatient,
                    allergies_summary: 'Penicillin',
                    medical_alerts_summary: 'Hypertension',
                }}
                permissions={mockPermissions}
                onOpenEditDrawer={vi.fn()}
                onBookAppointment={vi.fn()}
                onDoctorAction={vi.fn()}
                onUpdateMedicalAlerts={vi.fn()}
            />
        );

        expect(screen.getByText('Allergy Alert:')).toBeInTheDocument();
        expect(screen.getByTestId('profile-allergies-text')).toHaveTextContent('Penicillin');
        expect(screen.getByTestId('edit-medical-alerts-button')).toHaveTextContent('Update');
        expect(screen.queryByText(/RA 10173 SPI/i)).not.toBeInTheDocument();
        expect(screen.queryByTestId('profile-medical-alerts-text')).not.toBeInTheDocument();
    });

    it('renders estimated age only in patient header without Birth year suffix', () => {
        render(
            <PersistentPatientHeader
                patient={{
                    ...mockPatient,
                    birth_year: 2005,
                    estimated_age: 21,
                }}
                permissions={mockPermissions}
                onOpenEditDrawer={vi.fn()}
                onBookAppointment={vi.fn()}
                onDoctorAction={vi.fn()}
            />
        );

        expect(screen.getByText('Estimated age: 21 yrs')).toBeInTheDocument();
        expect(screen.queryByText(/Birth year:/i)).not.toBeInTheDocument();
    });

    it('portals EditPatientDrawer above mobile navigation and action dock with visible save footer', () => {
        render(
            <div className="overflow-hidden">
                <EditPatientDrawer
                    isOpen={true}
                    onClose={vi.fn()}
                    patient={{
                        ...mockPatient,
                        birth_year: 2005,
                        estimated_age: 21,
                    }}
                    onPatientUpdated={vi.fn()}
                />
            </div>
        );

        const drawer = screen.getByTestId('edit-patient-drawer');
        expect(drawer.parentElement).toBe(document.body);
        expect(drawer.className).toContain('z-[1100]');
        expect(drawer.className).toContain('h-[100dvh]');
        expect(screen.getByTestId('submit-edit-patient')).toBeVisible();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible();
    });
});
