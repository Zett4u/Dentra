<?php

namespace App\Domains\Billing\Services;

use App\Support\ClinicTimezone;
use Carbon\CarbonInterface;

class PaymentReceiptPayloadBuilder
{
    /**
     * Build a canonical receipt payload supporting service-only, package-only,
     * and combined multi-service + multi-package transactions.
     *
     * @param  array<int, array<string, mixed>>  $serviceAllocations
     * @param  array<int, array<string, mixed>>  $packageAllocations
     * @param  array<string, mixed>  $meta
     * @return array<string, mixed>
     */
    public function build(array $serviceAllocations, array $packageAllocations, array $meta): array
    {
        $servicePaidTotal = round(array_sum(array_map(
            fn (array $a) => (float) ($a['paid_amount'] ?? 0),
            $serviceAllocations
        )), 2);

        $packagePaidTotal = round(array_sum(array_map(
            fn (array $a) => (float) ($a['amount_paid'] ?? 0),
            $packageAllocations
        )), 2);

        $totalCollected = round($servicePaidTotal + $packagePaidTotal, 2);

        $remainingServiceBalance = array_key_exists('remaining_service_balance', $meta)
            ? round((float) $meta['remaining_service_balance'], 2)
            : round(array_sum(array_map(
                fn (array $a) => (float) ($a['remaining_balance'] ?? 0),
                $serviceAllocations
            )), 2);

        $remainingPackageBalance = array_key_exists('remaining_package_balance', $meta)
            ? round((float) $meta['remaining_package_balance'], 2)
            : round(array_sum(array_map(
                fn (array $a) => (float) ($a['remaining_balance'] ?? 0),
                $packageAllocations
            )), 2);

        $totalBilled = array_key_exists('total_billed', $meta)
            ? round((float) $meta['total_billed'], 2)
            : round(
                array_sum(array_map(fn (array $a) => (float) ($a['net_fee'] ?? $a['paid_amount'] ?? 0), $serviceAllocations))
                + $packagePaidTotal,
                2
            );

        $balanceDue = array_key_exists('balance_due', $meta)
            ? round((float) $meta['balance_due'], 2)
            : round($remainingServiceBalance + $remainingPackageBalance, 2);

        $paymentStatus = $meta['payment_status'] ?? null;
        if (! $paymentStatus) {
            if ($totalCollected > 0 && $balanceDue <= 0.001) {
                $paymentStatus = 'PAID IN FULL';
            } elseif ($totalCollected > 0) {
                $paymentStatus = 'PARTIALLY PAID';
            } else {
                $paymentStatus = 'UNPAID';
            }
        }

        // Backward-compatible flat items array for existing receipt consumers
        $items = $meta['items'] ?? null;
        if ($items === null) {
            $items = [];
            foreach ($serviceAllocations as $svc) {
                $items[] = [
                    'tooth_number' => $svc['tooth_number'] ?? null,
                    'procedure_name' => $svc['procedure_name'] ?? ($svc['invoice_number'] ?? 'Dental Service'),
                    'base_fee' => (float) ($svc['base_fee'] ?? $svc['net_fee'] ?? $svc['paid_amount'] ?? 0),
                    'discount_amount' => (float) ($svc['discount_amount'] ?? 0),
                    'net_fee' => (float) ($svc['net_fee'] ?? $svc['paid_amount'] ?? 0),
                    'paid_amount' => (float) ($svc['paid_amount'] ?? 0),
                    'balance' => (float) ($svc['remaining_balance'] ?? 0),
                    'allocation_type' => 'service',
                ];
            }
            foreach ($packageAllocations as $pkg) {
                $paid = (float) ($pkg['amount_paid'] ?? 0);
                $items[] = [
                    'tooth_number' => null,
                    'procedure_name' => trim(($pkg['package_name'] ?? 'Treatment Package') . ' (Installment' . (! empty($pkg['remarks']) ? ': ' . $pkg['remarks'] : '') . ')'),
                    'base_fee' => $paid,
                    'discount_amount' => 0.0,
                    'net_fee' => $paid,
                    'paid_amount' => $paid,
                    'balance' => (float) ($pkg['remaining_balance'] ?? 0),
                    'allocation_type' => 'package',
                ];
            }
        }

        $receiptDate = $meta['receipt_date'] ?? null;
        if ($receiptDate instanceof CarbonInterface) {
            $receiptDate = $receiptDate->format('M j, Y, g:i A');
        } elseif (! $receiptDate) {
            $receiptDate = now('Asia/Manila')->format('M j, Y, g:i A');
        }

        return [
            'receipt_number' => (string) ($meta['receipt_number'] ?? ''),
            'payment_number' => $meta['payment_number'] ?? null,
            'invoice_id' => isset($meta['invoice_id']) ? (int) $meta['invoice_id'] : null,
            'visit_id' => isset($meta['visit_id']) ? (int) $meta['visit_id'] : null,
            'receipt_date' => $receiptDate,
            'patient_id' => isset($meta['patient_id']) ? (int) $meta['patient_id'] : null,
            'patient_name' => (string) ($meta['patient_name'] ?? 'Patient'),
            'patient_email' => $meta['patient_email'] ?? null,
            'doctor_name' => (string) ($meta['doctor_name'] ?? 'Authorized Clinic Representative'),
            'payment_method' => $meta['payment_method'] ?? 'cash',
            'reference_number' => $meta['reference_number'] ?? null,
            'total_billed' => $totalBilled,
            'total_paid' => $totalCollected,
            'total_collected' => $totalCollected,
            'balance_due' => $balanceDue,
            'remaining_service_balance' => $remainingServiceBalance,
            'remaining_package_balance' => $remainingPackageBalance,
            'payment_status' => $paymentStatus,
            'service_allocations' => array_values($serviceAllocations),
            'package_allocations' => array_values($packageAllocations),
            'items' => $items,
        ];
    }
}
