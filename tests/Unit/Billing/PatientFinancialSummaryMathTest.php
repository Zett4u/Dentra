<?php

namespace Tests\Unit\Billing;

use App\Domains\Billing\Services\PatientFinancialSummaryService;
use PHPUnit\Framework\TestCase;

class PatientFinancialSummaryMathTest extends TestCase
{
    public function test_integer_cents_conversions_avoid_floating_point_drift(): void
    {
        $sumCents = PatientFinancialSummaryService::toCents('0.10')
            + PatientFinancialSummaryService::toCents('0.20');
        $this->assertSame(30, $sumCents);
        $this->assertSame(0.30, PatientFinancialSummaryService::fromCents($sumCents));

        $discountCents = PatientFinancialSummaryService::toCents('1500.00')
            - PatientFinancialSummaryService::toCents('333.33');
        $this->assertSame(116667, $discountCents);
        $this->assertSame(1166.67, PatientFinancialSummaryService::fromCents($discountCents));
    }

    public function test_financial_status_engine_resolves_unpaid_partial_paid_and_credit_states(): void
    {
        $this->assertSame('UNPAID', PatientFinancialSummaryService::resolveFinancialStatus(150000, 0));
        $this->assertSame('PARTIALLY PAID', PatientFinancialSummaryService::resolveFinancialStatus(150000, 100000));
        $this->assertSame('PAID', PatientFinancialSummaryService::resolveFinancialStatus(150000, 150000));
        $this->assertSame('CREDIT', PatientFinancialSummaryService::resolveFinancialStatus(100000, 150000));
    }

    public function test_running_four_day_patient_account_balance_progression(): void
    {
        $charges = PatientFinancialSummaryService::toCents(1500);
        $payments = PatientFinancialSummaryService::toCents(1000);
        $this->assertSame(500.00, PatientFinancialSummaryService::fromCents(max(0, $charges - $payments)));
        $this->assertSame('PARTIALLY PAID', PatientFinancialSummaryService::resolveFinancialStatus($charges, $payments));

        // Day 2: +1500 charge, +1000 payment => 1000 outstanding
        $charges += PatientFinancialSummaryService::toCents(1500);
        $payments += PatientFinancialSummaryService::toCents(1000);
        $this->assertSame(1000.00, PatientFinancialSummaryService::fromCents(max(0, $charges - $payments)));

        // Day 3: +1000 charge, +0 payment => 2000 outstanding
        $charges += PatientFinancialSummaryService::toCents(1000);
        $this->assertSame(2000.00, PatientFinancialSummaryService::fromCents(max(0, $charges - $payments)));

        // Day 4: +2000 settlement => 0 outstanding & PAID
        $payments += PatientFinancialSummaryService::toCents(2000);
        $this->assertSame(0.00, PatientFinancialSummaryService::fromCents(max(0, $charges - $payments)));
        $this->assertSame('PAID', PatientFinancialSummaryService::resolveFinancialStatus($charges, $payments));
    }
}
