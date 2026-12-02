import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ClinicWebsite from '../Pages/Public/ClinicWebsite';

vi.mock('@inertiajs/react', () => ({
    Head: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    Link: ({ href, children, ...props }: { href: string; children?: React.ReactNode; [key: string]: unknown }) => (
        <a href={href} {...props}>{children}</a>
    ),
}));

const mockClinic = {
    name: 'Zen Dental Aesthetic Studio',
    slug: 'zen-dental',
    logo_url: null,
    headline: 'Advanced Cosmetic & Restorative Dentistry at Zen Dental',
    about: 'Dedicated to painless, comprehensive dental treatments with state-of-the-art clinical workflows.',
    primary_phone: '+63 917 888 9999',
    contact_email: 'info@zendental.ph',
};

const mockBranches = [
    {
        id: 1,
        name: 'Makati Flagship',
        slug: 'makati-flagship',
        address: '101 Ayala Avenue, Makati City',
        phone: '+63 2 8123 4567',
        reply_to_email: 'makati@zendental.ph',
        operating_hours: 'Mon–Sat: 9:00 AM – 6:00 PM',
    },
];

const mockDentists = [
    {
        id: 10,
        name: 'Dr. Carlos Dominguez, DMD',
        specialization: 'Prosthodontics & Aesthetic Dentistry',
        prc_license_number: 'PRC Verified',
        bio: 'Over 15 years specializing in cosmetic veneers, smile designs, and full-mouth rehabilitations.',
    },
];

const mockServices = [
    {
        id: 101,
        name: 'Comprehensive Oral Prophylaxis',
        category: 'Preventive Care',
        description: 'Ultrasonic scaling and stain removal with topical fluoride application.',
        price: '₱1,800.00',
        duration: '45 mins',
    },
];

const mockPackages = [
    {
        id: 201,
        name: 'Complete Smile Whitening Plan',
        description: 'In-chair laser whitening with custom take-home maintenance kit.',
        price: '₱12,500.00',
        sessions_count: 2,
    },
];

describe('Individual Clinic Public Website ({clinic-slug}.dentra.com)', () => {
    it('renders clinic branding, branches, verified dentists, services, packages, and staff login link', () => {
        render(
            <ClinicWebsite
                clinic={mockClinic}
                branches={mockBranches}
                dentists={mockDentists}
                services={mockServices}
                packages={mockPackages}
                corporateHomeUrl="/"
                appLoginUrl="/login?clinic=zen-dental"
            />
        );

        // 1. Branding & Header
        expect(screen.getAllByText('Zen Dental Aesthetic Studio').length).toBeGreaterThan(0);
        expect(screen.getByText('Advanced Cosmetic & Restorative Dentistry at Zen Dental')).toBeInTheDocument();
        expect(screen.getByTestId('clinic-staff-login-link')).toHaveAttribute('href', '/login?clinic=zen-dental');

        // 2. Branch details
        expect(screen.getByText('Makati Flagship')).toBeInTheDocument();
        expect(screen.getByText('101 Ayala Avenue, Makati City')).toBeInTheDocument();
        expect(screen.getByText('Mon–Sat: 9:00 AM – 6:00 PM')).toBeInTheDocument();

        // 3. Attending Dentist
        expect(screen.getByText('Dr. Carlos Dominguez, DMD')).toBeInTheDocument();
        expect(screen.getByText('Prosthodontics & Aesthetic Dentistry')).toBeInTheDocument();
        expect(screen.getByText('PRC Verified')).toBeInTheDocument();

        // 4. Services & Packages
        expect(screen.getByText('Comprehensive Oral Prophylaxis')).toBeInTheDocument();
        expect(screen.getByText('₱1,800.00')).toBeInTheDocument();
        expect(screen.getByText('Complete Smile Whitening Plan')).toBeInTheDocument();
        expect(screen.getByText('₱12,500.00')).toBeInTheDocument();

        // 5. Booking Form Elements
        expect(screen.getByLabelText(/First Name/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/Last Name/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/Email Address/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/Mobile Contact Number/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Confirm Appointment Request/i })).toBeInTheDocument();
    });

    it('allows patient to input form values', () => {
        render(
            <ClinicWebsite
                clinic={mockClinic}
                branches={mockBranches}
                dentists={mockDentists}
                services={mockServices}
                packages={mockPackages}
                corporateHomeUrl="/"
                appLoginUrl="/login?clinic=zen-dental"
            />
        );

        const firstNameInput = screen.getByPlaceholderText('Maria');
        const lastNameInput = screen.getByPlaceholderText('Santos');
        const emailInput = screen.getByPlaceholderText('patient@example.com');

        fireEvent.change(firstNameInput, { target: { value: 'Elena' } });
        fireEvent.change(lastNameInput, { target: { value: 'Cruz' } });
        fireEvent.change(emailInput, { target: { value: 'elena@cruz.ph' } });

        expect(firstNameInput).toHaveValue('Elena');
        expect(lastNameInput).toHaveValue('Cruz');
        expect(emailInput).toHaveValue('elena@cruz.ph');
    });
});
