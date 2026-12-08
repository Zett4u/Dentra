import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SoapNotesEditor, type ClinicalNoteData } from '@/Components/Clinical/SoapNotesEditor';
import { CompleteVisitModal } from '@/Components/Clinical/CompleteVisitModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import type { ReactNode } from 'react';
import type { FoundationBranch, FoundationMember } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

const mockUsePage = vi.fn();

vi.mock('@inertiajs/react', () => ({
    router: {
        reload: vi.fn(),
        visit: vi.fn(),
    },
    Link: ({
        href,
        children,
        className,
        'aria-label': ariaLabel,
    }: {
        href: string;
        children?: ReactNode;
        className?: string;
        'aria-label'?: string;
    }) => (
        <a href={href} className={className} aria-label={ariaLabel}>
            {children}
        </a>
    ),
    usePage: () => mockUsePage(),
}));

describe('Task 3.1 Option A — Clinical Workflow vs Professional Signing Separation UI', () => {
    beforeEach(() => {
        mockUsePage.mockReturnValue({
            url: '/app/clinical/encounters/101',
            props: {
                auth: { user: { id: 10, role: 'org_owner', name: 'Clinic Owner' } },
                tenant: { id: 1, role: 'org_owner', name: 'Dental Clinic', operations_mode: 'team_based' },
                branch: { id: 1, name: 'Main Branch', timezone: 'Asia/Manila', operations_mode: 'inherited' },
                capabilities: {
                    'clinical_records.read': true,
                    'clinical_records.write': true,
                    'clinical_records.sign': false,
                    'users.manage': true,
                },
                effectiveAccess: {
                    role: 'org_owner',
                    is_admin: true,
                    is_verified_dentist: false,
                    operations_mode: 'team_based',
                    modules: {
                        dashboard: true,
                        dcc: true,
                        reception: true,
                        patients: true,
                        calendar: true,
                        follow_up: true,
                        billing: true,
                        admin: true,
                    },
                    actions: {
                        clinical_read: true,
                        clinical_write: true,
                        clinical_sign: false,
                    },
                },
                unreadNotificationsCount: 0,
                navigation: { banner: null },
            },
        });
    });

    const baseNote: ClinicalNoteData = {
        id: 1,
        subjective: 'Chief complaint',
        objective: 'Clinical findings',
        assessment: 'Diagnosis',
        plan: 'Plan',
        is_locked: false,
        locked_at: null,
        version: 1,
        amendments: [],
    };

    it('SoapNotesEditor allows draft preparation but disables Sign & Lock when canSignClinical is false', () => {
        render(<SoapNotesEditor visitId={101} initialNote={baseNote} canSignClinical={false} />);

        const saveBtn = screen.getByTestId('btn-soap-save-draft') as HTMLButtonElement;
        const signBtn = screen.getByTestId('btn-soap-sign-lock') as HTMLButtonElement;

        expect(saveBtn.disabled).toBe(false);
        expect(signBtn.disabled).toBe(true);
        expect(screen.getByTestId('soap-signing-restricted-badge').textContent).toContain('Signing requires verified PRC');
    });

    it('SoapNotesEditor disables Add Amendment on locked note when canSignClinical is false', () => {
        render(
            <SoapNotesEditor
                visitId={101}
                initialNote={{ ...baseNote, is_locked: true }}
                canSignClinical={false}
            />
        );

        const amendBtn = screen.getByTestId('btn-soap-add-amendment') as HTMLButtonElement;
        expect(amendBtn.disabled).toBe(true);
    });

    it('CompleteVisitModal opens signing/completion interface showing PRC verification requirement when canSignClinical is false', () => {
        render(
            <CompleteVisitModal
                isOpen={true}
                onClose={vi.fn()}
                visitId={101}
                patient={{ id: 1, name: 'Ana Reyes', chart_number: 'PT-01' }}
                currentDoctor={{ id: 10, name: 'Clinic Owner' }}
                ledgerRows={[]}
                visitTotals={{ fee: 1000, discount: 0, net: 1000, paid: 0, balance: 1000 }}
                canSignClinical={false}
                onCompleteSuccess={vi.fn()}
            />
        );

        expect(screen.getByTestId('cw-signing-verification-required-banner').textContent).toContain(
            'Verified PRC Credentials Required'
        );
        const submitBtn = document.getElementById('cwFinalizeCompleteVisitBtn') as HTMLButtonElement;
        expect(submitBtn.disabled).toBe(true);
    });

    it('MemberDetailDrawer offers all_in_one preset option for org_owner and admin roles', () => {
        render(
            <MemberDetailDrawer
                member={
                    {
                        id: 1,
                        user_id: 22,
                        name: 'Owner Account',
                        email: 'owner@dentra.test',
                        tenant_role: 'org_owner',
                        operational_preset: 'team_based',
                        status: 'active',
                        assigned_branch_ids: [1],
                        branch_ids: [1],
                        branch_names: ['Main Branch'],
                    } as unknown as FoundationMember
                }
                currentUserId={99}
                branches={[{ id: 1, name: 'Main Branch', status: 'active' } as FoundationBranch]}
                canManageTeam={true}
                canManageRoles={true}
                onClose={vi.fn()}
                onSuccess={vi.fn()}
                onError={vi.fn()}
            />
        );

        const trigger = screen.getByTestId('select-operational-preset');
        fireEvent.click(trigger);
        expect(screen.getByText(/All-in-One Access/i)).toBeDefined();
    });

    it('AppShellLayout shows Clinical Operations alongside Administration for a team_based org_owner with all_in_one modules', () => {
        render(
            <AppShellLayout activeSection="dcc">
                <div>Workspace Content</div>
            </AppShellLayout>
        );

        expect(document.querySelector('[data-sidebar-section="Clinical Operations"]')).not.toBeNull();
        expect(document.querySelector('[data-sidebar-section="Administration"]')).not.toBeNull();
        expect(screen.getByLabelText('Doctor Command Center')).toBeDefined();
        expect(screen.getByLabelText('Workforce Management')).toBeDefined();
    });
});
