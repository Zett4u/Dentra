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
});
