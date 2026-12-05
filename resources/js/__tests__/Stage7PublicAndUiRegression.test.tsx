import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import LoginNotice from '@/Pages/Auth/LoginNotice';
import ResetPassword from '@/Pages/Auth/ResetPassword';
import PatientConfirmation from '@/Pages/Appointments/PatientConfirmation';
import PlatformOverview from '@/Pages/Platform/Overview';
import PlatformMonitoring from '@/Pages/Platform/Monitoring';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { VisitReceiptModal } from '@/Components/Clinical/VisitReceiptModal';

let mockPageProps: Record<string, any> = {};

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: any) => <title>{title}</title>,
    Link: ({ children, href, className, onClick, ...rest }: any) => (
        <a href={href} className={className} onClick={onClick} {...rest}>
            {children}
        </a>
    ),
    router: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        reload: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        url: '/login',
        props: mockPageProps,
    }),
    useForm: (initial: Record<string, any>) => {
        const [data, setDataState] = React.useState(initial);
        return {
            data,
            setData: (key: string, value: any) =>
                setDataState((prev) => ({ ...prev, [key]: value })),
            post: vi.fn(),
            processing: false,
            errors: {},
        };
    },
}));

vi.mock('axios', () => ({
    default: {
        get: vi.fn().mockResolvedValue({ data: { success: true } }),
        post: vi.fn().mockResolvedValue({ data: { success: true } }),
        patch: vi.fn().mockResolvedValue({ data: { success: true } }),
    },
}));

describe('Stage 7 Public Website & Authenticated UI Remediation Regression Suite', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockPageProps = {
            auth: {
                user: {
                    id: 1,
                    name: 'Dr. Clara Vega',
                    role: 'doctor',
                    email: 'clara@clinic.test',
                },
            },
            tenant: { id: 1, name: 'Bright Smile Dental', slug: 'bright-smile' },
            branch: { id: 1, name: 'Makati Main' },
            capabilities: {
                patients: { view: true },
                appointments: { view: true },
                queue: { view: true },
                billing: { view: true },
            },
            navigation: {
                subscription_state: 'active',
                is_read_only: false,
                items: [],
            },
            effectiveAccess: {
                is_read_only: false,
                modules: { packages: true },
            },
        };
    });

    it('FE-PUB-01 & FE-PUB-02: LoginNotice renders PublicSiteLayout sections, success/loginHint prefill, invitation notice, and error mappings with zero fabricated claims', () => {
        const publicBaseProps = {
            auth: null,
            tenant: null,
            branch: null,
            capabilities: {} as Record<string, boolean>,
            navigation: null,
        };
        const { rerender, container } = render(
            <LoginNotice
                {...publicBaseProps}
                devAuthEnabled={false}
                success="Your password has been reset successfully."
                loginHint="dr.clara@clinic.test"
                notice="workforce_invitation_ready"
                ssoUrl="/auth/xoftware-redirect"
            />
        );

        // PublicSiteLayout landmarks & sections
        expect(container.querySelector('header')).not.toBeNull();
        expect(container.querySelector('main')).not.toBeNull();
        expect(container.querySelector('footer')).not.toBeNull();
        expect(container.querySelector('h1')).not.toBeNull();
        expect(screen.getByText(/Live Scheduling & Calendar Stream/i)).toBeInTheDocument();
        expect(screen.getByText(/Walk-In Triage & Waiting Room TV/i)).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: /Central Identity Federation/i })).toBeInTheDocument();

        // Success flash + workforce invitation banner + loginHint prefill
        expect(screen.getByText(/Your password has been reset successfully\./i)).toBeInTheDocument();
        const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement | null;
        expect(emailInput).not.toBeNull();
        expect(emailInput?.value).toBe('dr.clara@clinic.test');

        // Zero fabricated vanity numbers or testimonials
        const fullText = container.textContent ?? '';
        expect(fullText).not.toMatch(/500\+\s*clinics/i);
        expect(fullText).not.toMatch(/99\.99%\s*uptime\s*SLA/i);
        expect(fullText).not.toContain('Dominguez');

        // Error mappings: INVITATION_EXPIRED and UNAUTHORIZED_ROLE
        rerender(
            <LoginNotice
                {...publicBaseProps}
                devAuthEnabled={false}
                error="INVITATION_EXPIRED"
                ssoUrl="/auth/xoftware-redirect"
            />
        );
        expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
        expect(container.textContent).toMatch(/expired/i);

        // Remember-me checkbox is opt-in (unchecked by default), toggleable, and never writes credentials to storage
        const rememberCheckbox = screen.getByTestId('workforce-remember-checkbox') as HTMLInputElement;
        expect(rememberCheckbox.checked).toBe(false);
        expect(screen.getByText(/Keep me signed in on this device for 30 days/i)).toBeInTheDocument();
        rememberCheckbox.click();
        expect((screen.getByTestId('workforce-remember-checkbox') as HTMLInputElement).checked).toBe(true);
        expect(window.localStorage.length).toBe(0);
        expect(window.sessionStorage.length).toBe(0);

        rerender(
            <LoginNotice
                {...publicBaseProps}
                devAuthEnabled={false}
                error="UNAUTHORIZED_ROLE"
                ssoUrl="/auth/xoftware-redirect"
            />
        );
        expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
        expect(container.textContent).toMatch(/role|authorized|access/i);
    });

    it('renders dedicated Create Workforce Account panel with password strength indicator and omits Enterprise SSO in invitation mode', () => {
        const publicBaseProps = {
            auth: null,
            tenant: null,
            branch: null,
            capabilities: {} as Record<string, boolean>,
            navigation: null,
        };
        render(
            <LoginNotice
                {...publicBaseProps}
                devAuthEnabled={false}
                notice="workforce_invitation_ready"
                invitationToken="test-invite-token"
                invitationClinic="Zen Clinic"
                invitationRole="doctor"
                invitationFirstName="Zen"
                invitationLastName="Gango"
                ssoUrl="/auth/xoftware-redirect"
            />
        );

        // Dedicated Create Workforce Account Panel
        expect(screen.getByRole('heading', { name: /Create Workforce Account/i })).toBeInTheDocument();
        expect(screen.getByText(/Set up your clinic credentials to activate your account/i)).toBeInTheDocument();
        expect(screen.getAllByText(/Doctor/i).length).toBeGreaterThan(0);

        // Omission of Enterprise SSO in invitation mode
        expect(screen.queryByText(/Or Enterprise Single Sign-On/i)).not.toBeInTheDocument();
        expect(screen.queryByTestId('xoftware-sso-button')).not.toBeInTheDocument();
        expect(screen.queryByText(/Single Sign-On protected by PKCE/i)).not.toBeInTheDocument();

        // Password Strength Indicator present, bullet text requirements omitted
        const strengthBar = screen.getByTestId('password-strength');
        expect(strengthBar).toBeInTheDocument();
        expect(screen.queryByText(/At least one uppercase letter/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/At least one lowercase letter/i)).not.toBeInTheDocument();

        // Live strength updates
        const pwdInput = screen.getByTestId('invite-password-input');
        fireEvent.change(pwdInput, { target: { value: 'short' } });
        expect(screen.getByText('Weak')).toBeInTheDocument();

        fireEvent.change(pwdInput, { target: { value: 'P@ssword123' } });
        expect(screen.getByText('Strong')).toBeInTheDocument();

        // Submit button and return link
        expect(screen.getByTestId('activate-account-button')).toBeInTheDocument();
        expect(screen.getByText(/Already set up\? Return to Sign In/i)).toBeInTheDocument();
    });

    it('FE-PUB-04: ResetPassword renders h1, htmlFor labels, live password rule checklist, show/hide toggles, match indicator, and Return to Sign In link', () => {
        const { container } = render(
            <ResetPassword token="stage7-token" email="doctor@clinic.test" />
        );

        const h1 = container.querySelector('h1');
        expect(h1).not.toBeNull();
        expect(h1?.textContent).toMatch(/Establish New Password/i);

        // htmlFor labels linked to inputs
        expect(screen.getByLabelText(/Email Address/i)).toHaveAttribute('id', 'reset-email');
        const pwdInput = screen.getByLabelText(/^New Password$/i) as HTMLInputElement;
        const confirmInput = screen.getByLabelText(/Confirm New Password/i) as HTMLInputElement;
        expect(pwdInput.id).toBe('reset-password');
        expect(confirmInput.id).toBe('reset-password-confirmation');

        // Show/hide password toggles
        const togglePwd = screen.getByRole('button', { name: /Show new password/i });
        expect(pwdInput.type).toBe('password');
        fireEvent.click(togglePwd);
        expect(pwdInput.type).toBe('text');

        const toggleConfirm = screen.getByRole('button', { name: /Show password confirmation/i });
        expect(confirmInput.type).toBe('password');
        fireEvent.click(toggleConfirm);
        expect(confirmInput.type).toBe('text');

        // Live rule checklist + match indicator
        expect(screen.getByText(/At least 8 characters/i)).toBeInTheDocument();
        expect(screen.getByText(/At least one uppercase letter/i)).toBeInTheDocument();
        expect(screen.getByText(/At least one lowercase letter/i)).toBeInTheDocument();
        expect(screen.getByText(/At least one number/i)).toBeInTheDocument();

        fireEvent.change(pwdInput, { target: { value: 'StrongPass1' } });
        expect(screen.getByText(/Requirements Met/i)).toBeInTheDocument();

        fireEvent.change(confirmInput, { target: { value: 'Mismatch1' } });
        expect(container.querySelector('#reset-password-match-status')?.textContent).toMatch(/match/i);

        fireEvent.change(confirmInput, { target: { value: 'StrongPass1' } });
        expect(container.querySelector('#reset-password-match-status')?.textContent).toMatch(/match/i);

        // Return to Sign In link
        const returnLink = screen.getByRole('link', { name: /Return to Sign In/i });
        expect(returnLink).toHaveAttribute('href', '/login');
    });

    it('FE-PUB-06: PatientConfirmation uses #122a50/#0d9488 clinical brand unity, zero legacy Dominguez strings, and role=alert on error', async () => {
        (axios.post as any).mockRejectedValueOnce({
            response: { data: { message: 'Token already consumed.' } },
        });

        const { container } = render(
            <PatientConfirmation
                viewState="confirm"
                status="ACTIVE"
                message="Please confirm your appointment."
                clinicName="Dentra Dental Aesthetics"
                appointment={{
                    id: 77,
                    patientFirstName: 'Clara',
                    doctorName: 'Dr. Marco Cruz',
                    clinicName: 'Dental Clinic',
                    branchName: 'Makati Branch',
                    branchAddress: '100 Ayala Ave',
                    dateLabel: 'Friday, Nov 20, 2026 • 10:00 AM - 11:00 AM',
                    purpose: 'Dental Consultation & Assessment',
                    schedulingType: 'fixed_one_hour',
                    rawToken: 'valid-stage7-token',
                }}
            />
        );

        // Brand unity tokens present; legacy clinic fallback strings strictly absent
        expect(container.innerHTML).toContain('#122a50');
        expect(container.innerHTML).toContain('#0d9488');
        expect(container.textContent).not.toContain('Dominguez');
        expect(container.textContent).not.toContain('Dental Care & Aesthetics');
        expect(container.textContent).toContain('Dental Clinic');

        // Trigger error -> must display role="alert"
        const confirmBtn = screen.getByRole('button', { name: /Confirm My Appointment/i });
        fireEvent.click(confirmBtn);

        await waitFor(() => {
            const alert = screen.getByRole('alert');
            expect(alert).toHaveTextContent(/Token already consumed/i);
        });
    });

    it('FE-UX-03: Platform Overview and Monitoring render honest 0 and Telemetry Unavailable instead of fabricated numbers when props are empty', () => {
        const { container: overviewContainer } = render(
            <PlatformOverview
                appEnvironment="testing"
                appVersion="2.0"
                metrics={{
                    clinics: { total: 0, active: 0, suspended: 0, expired: 0 },
                    branches: { total: 0, active: 0 },
                    workforce: { total_unique: 0, administrators: 0, doctors: 0, receptionists: 0 },
                    patients: { total_registered: 0 },
                    invitations: { pending: 0 },
                    central_connection: { status: 'disconnected', is_connected: false, environment: 'testing' },
                    webhooks: { last_24h_count: 0 },
                    support: { open_tickets: 0, unresolved_incidents: 0 },
                    recent_security_events: [],
                }}
            />
        );

        const overviewText = overviewContainer.textContent ?? '';
        expect(overviewText).toContain('Telemetry Unavailable');
        expect(overviewText).not.toContain('28');

        const { container: monitoringContainer } = render(
            <PlatformMonitoring
                initialTab="health"
                appEnvironment="testing"
                health={{ subsystems: {} }}
                httpTelemetry={{ recent_events: [] }}
                securityChecks={{ checks: [], recent_signals: [] }}
                auditTrail={{ events: [] }}
                incidents={[]}
                platformOperators={[]}
            />
        );

        const monitoringText = monitoringContainer.textContent ?? '';
        expect(monitoringText).toContain('Telemetry Unavailable');
        expect(monitoringText).not.toContain('11 of 11');
        expect(monitoringText).not.toContain('480');
    });

    it('FE-UX-04 & FE-UX-07: AppShellLayout omits dead "3" notification badge and hides closed user-menu-panel with hidden + aria-hidden', () => {
        const { container } = render(
            <AppShellLayout activeSection="dashboard" title="Clinic Dashboard">
                <div>Body content</div>
            </AppShellLayout>
        );

        // Dead notification bell with hardcoded "3" badge is gone
        expect(container.querySelector('.bi-bell')).toBeNull();
        expect(container.querySelector('.bi-bell-fill')).toBeNull();

        // Closed user-menu-panel has hidden and aria-hidden="true"
        const menuPanel = screen.getByTestId('user-menu-panel');
        expect(menuPanel).toHaveAttribute('hidden');
        expect(menuPanel).toHaveAttribute('aria-hidden', 'true');

        // Opening menu toggles attributes cleanly
        fireEvent.click(screen.getByTestId('user-menu-button'));
        expect(menuPanel).not.toHaveAttribute('hidden');
        expect(menuPanel).toHaveAttribute('aria-hidden', 'false');
    });

    it('FE-UX-06 & FE-UX-15: VisitReceiptModal renders rose role=alert on email failure and uses Dental Clinic fallback (zero Dominguez)', async () => {
        (axios.post as any).mockRejectedValueOnce({
            response: { data: { message: 'SMTP transport offline.' } },
        });

        const { container } = render(
            <VisitReceiptModal
                isOpen={true}
                onClose={vi.fn()}
                visitId={42}
                receipt={{
                    receipt_number: 'REC-2026-0042',
                    visit_id: 42,
                    receipt_date: '2026-11-18 10:00 AM',
                    patient_name: 'Clara Vega',
                    doctor_name: 'Dr. Marco Cruz',
                    total_billed: 1500,
                    total_paid: 1500,
                    balance_due: 0,
                    payment_status: 'PAID IN FULL',
                    items: [],
                }}
            />
        );

        expect(container.textContent).toContain('Dental Clinic');
        expect(container.textContent).not.toContain('Dominguez');

        fireEvent.click(screen.getByRole('button', { name: /Email Receipt/i }));

        await waitFor(() => {
            const status = screen.getByTestId('visit-receipt-email-status');
            expect(status).toHaveAttribute('role', 'alert');
            expect(status.className).toContain('bg-rose-50');
            expect(status.className).toContain('text-rose-700');
            expect(status.className).not.toContain('bg-emerald-50');
            expect(status).toHaveTextContent(/SMTP transport offline/i);
        });
    });
});
