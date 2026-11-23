import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PatientLogsSection } from '@/Components/Clinical/PatientLogsSection';

const mockLogs = [
    {
        id: 101,
        occurred_at: '2026-11-23T04:03:23.000Z',
        title: 'Digital Index Card: Composite Restoration',
        description: 'Tooth: 16 • Fee: ₱1,500.00 • Status: completed',
        category: 'digital_index_card',
        actor_name: 'Victoria Dominguez',
        ip_address: '127.0.0.1',
        visit_id: 1,
    },
    {
        id: 102,
        occurred_at: '2026-11-23T04:03:22.000Z',
        title: 'Treatment Ledger Audit: PROCEDURE ADDED',
        description: "Added 'Composite Restoration' (Tooth 16): Fee ₱1,500.00, Paid ₱1,500.00",
        category: 'treatment_ledger',
        actor_name: 'Victoria Dominguez',
        ip_address: '127.0.0.1',
        visit_id: 1,
    },
    {
        id: 103,
        occurred_at: '2026-11-23T03:30:00.000Z',
        title: 'Doctor Transfer: Assigned to Dr. Rizal',
        description: 'Transferred from Dr. Dominguez to Dr. Rizal',
        category: 'doctor_transfer',
        actor_name: 'Admin User',
        ip_address: '127.0.0.1',
        visit_id: null,
    },
];

describe('PatientLogsSection Component', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockImplementation((_url: string) => {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: { activity: mockLogs } }),
                });
            })
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('renders with clean "Logs" title and collapsed by default', () => {
        render(<PatientLogsSection patientId={1} initialOpen={false} />);

        expect(screen.getByText('Logs')).toBeInTheDocument();
        expect(screen.getByText('Expand')).toBeInTheDocument();
        expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    });

    it('expands on toggle and fetches activity logs from backend', async () => {
        render(<PatientLogsSection patientId={1} initialOpen={false} />);

        const toggleBtn = screen.getByTestId('patient-logs-toggle-btn');
        fireEvent.click(toggleBtn);

        await waitFor(() => {
            expect(screen.getByRole('tablist')).toBeInTheDocument();
        });

        // Preference filter tabs exist
        expect(screen.getByTestId('patient-logs-filter-all')).toBeInTheDocument();
        expect(screen.getByTestId('patient-logs-filter-clinical')).toBeInTheDocument();
        expect(screen.getByTestId('patient-logs-filter-appointments')).toBeInTheDocument();
        expect(screen.getByTestId('patient-logs-filter-financial')).toBeInTheDocument();
        expect(screen.getByTestId('patient-logs-filter-transfers')).toBeInTheDocument();

        // High-density desktop table headers
        expect(screen.getByText('Timestamp')).toBeInTheDocument();
        expect(screen.getByText('Category')).toBeInTheDocument();
        expect(screen.getByText('Event & Description')).toBeInTheDocument();
        expect(screen.getByText('Actor')).toBeInTheDocument();

        // Formatted log row entries
        expect(screen.getAllByText('Digital Index Card: Composite Restoration').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Treatment Ledger Audit: PROCEDURE ADDED').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Index Card').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Ledger').length).toBeGreaterThan(0);
    });

    it('filters log items when typing into search input', async () => {
        render(<PatientLogsSection patientId={1} initialOpen={true} />);

        await waitFor(() => {
            expect(screen.getByTestId('patient-logs-search-input')).toBeInTheDocument();
        });

        const searchInput = screen.getByTestId('patient-logs-search-input');
        fireEvent.change(searchInput, { target: { value: 'Transfer' } });

        expect(screen.getAllByText('Doctor Transfer: Assigned to Dr. Rizal').length).toBeGreaterThan(0);
        expect(screen.queryByText('Digital Index Card: Composite Restoration')).not.toBeInTheDocument();
    });

    it('switches filter preference and queries endpoint with category filter', async () => {
        render(<PatientLogsSection patientId={1} initialOpen={true} />);

        await waitFor(() => {
            expect(screen.getByTestId('patient-logs-filter-transfers')).toBeInTheDocument();
        });

        const transfersFilter = screen.getByTestId('patient-logs-filter-transfers');
        fireEvent.click(transfersFilter);

        expect(global.fetch).toHaveBeenCalledWith(
            expect.stringContaining('filter=transfers'),
            expect.any(Object)
        );
    });

    it('handles standard Laravel AuditTrailController format { success: true, activity: [...] }', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockImplementation(() =>
                Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            patient_id: 1,
                            chart_number: 'DEV-0001',
                            total_events: 1,
                            activity: [
                                {
                                    id: 999,
                                    occurred_at: '2026-11-23T04:00:00.000Z',
                                    title: 'Patient Profile Created',
                                    description: 'Registered Juan Dela Cruz',
                                    category: 'patient_lifecycle',
                                    actor_name: 'Reception Staff',
                                    ip_address: '127.0.0.1',
                                    visit_id: null,
                                },
                            ],
                        }),
                })
            )
        );

        render(<PatientLogsSection patientId={1} initialOpen={true} />);

        await waitFor(() => {
            expect(screen.getAllByText('Patient Profile Created').length).toBeGreaterThan(0);
        });
        expect(screen.getAllByText('Registered Juan Dela Cruz').length).toBeGreaterThan(0);
    });

    it('handles empty logs response gracefully without infinite refetching', async () => {
        const fetchMock = vi.fn().mockImplementation(() =>
            Promise.resolve({
                ok: true,
                json: () =>
                    Promise.resolve({
                        success: true,
                        patient_id: 1,
                        activity: [],
                    }),
            })
        );
        vi.stubGlobal('fetch', fetchMock);

        render(<PatientLogsSection patientId={1} initialOpen={true} />);

        await waitFor(() => {
            expect(screen.getByText('No logs recorded')).toBeInTheDocument();
        });

        // Verify fetch was called exactly once on open, not in an infinite loop
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('displays error state and retries on demand', async () => {
        let attempts = 0;
        const fetchMock = vi.fn().mockImplementation(() => {
            attempts++;
            if (attempts === 1) {
                return Promise.resolve({
                    ok: false,
                    status: 500,
                });
            }
            return Promise.resolve({
                ok: true,
                json: () =>
                    Promise.resolve({
                        success: true,
                        activity: [mockLogs[0]],
                    }),
            });
        });
        vi.stubGlobal('fetch', fetchMock);

        render(<PatientLogsSection patientId={1} initialOpen={true} />);

        await waitFor(() => {
            expect(screen.getByText('Failed to load logs')).toBeInTheDocument();
        });

        const retryBtn = screen.getByText('Retry');
        fireEvent.click(retryBtn);

        await waitFor(() => {
            expect(screen.getAllByText('Digital Index Card: Composite Restoration').length).toBeGreaterThan(0);
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('limits to 3 visible buttons on mobile with More button and BottomSheet', async () => {
        render(<PatientLogsSection patientId={1} initialOpen={true} />);

        await waitFor(() => {
            expect(screen.getByTestId('patient-logs-more-btn')).toBeInTheDocument();
        });

        // 3 visible buttons on mobile
        const allBtn = screen.getByTestId('patient-logs-filter-all');
        const clinicalBtn = screen.getByTestId('patient-logs-filter-clinical');
        const apptBtn = screen.getByTestId('patient-logs-filter-appointments');
        expect(allBtn.className).not.toContain('hidden');
        expect(clinicalBtn.className).not.toContain('hidden');
        expect(apptBtn.className).not.toContain('hidden');

        // 4th and 5th buttons hidden on mobile
        const billingBtn = screen.getByTestId('patient-logs-filter-financial');
        const transfersBtn = screen.getByTestId('patient-logs-filter-transfers');
        expect(billingBtn.className).toContain('hidden md:inline-flex');
        expect(transfersBtn.className).toContain('hidden md:inline-flex');

        // Click More button to open bottom sheet
        const moreBtn = screen.getByTestId('patient-logs-more-btn');
        fireEvent.click(moreBtn);

        expect(screen.getByTestId('patient-logs-sheet')).toBeInTheDocument();

        // Select 'Billing' from bottom sheet
        const sheetBillingBtn = screen.getByTestId('patient-logs-sheet-filter-financial');
        fireEvent.click(sheetBillingBtn);

        // Billing is now visible in the 3rd slot on mobile
        expect(screen.getByTestId('patient-logs-filter-financial').className).not.toContain('hidden');
        expect(screen.getByTestId('patient-logs-filter-appointments').className).toContain('hidden md:inline-flex');
    });
});
