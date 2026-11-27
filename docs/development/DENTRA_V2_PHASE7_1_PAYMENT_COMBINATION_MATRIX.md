# DENTRA V2 — Phase 7.1 Payment Combination Matrix

| Service Payment | Package Payment | Expected Behavior | Verified Backend & UI Coverage |
|---|---|---|---|
| None | None | No payment recorded; `show_receipt: false`, `receipt: null`, `UNPAID` | `Phase71UnifiedPaymentAndReceiptTest::test_dcc_checkout_none_none_issues_no_receipt` |
| Partial | None | Service receipt issued; `PARTIALLY PAID`, `remaining_service_balance > 0` | `Phase71UnifiedPaymentAndReceiptTest::test_dcc_checkout_partial_and_full_service_only_receipts`, `test_single_invoice_payment_returns_receipt_payload` |
| Full | None | Service receipt issued; `PAID IN FULL`, `remaining_service_balance = 0` | `Phase71UnifiedPaymentAndReceiptTest::test_dcc_checkout_partial_and_full_service_only_receipts` |
| None | Partial | Package-only receipt issued; `package_allocations` populated, zero fabricated clinical charges | `Phase71UnifiedPaymentAndReceiptTest::test_dcc_checkout_package_only_and_combined_service_plus_package`, `test_standalone_package_payment_returns_receipt_with_zero_clinical_charges` |
| None | Full | Package-only receipt issued; package transitions to `COMPLETED`, `remaining_package_balance = 0` | `Phase71UnifiedPaymentAndReceiptTest::test_combined_patient_checkout_supports_multi_service_and_multi_package_in_one_receipt` |
| Partial | Partial | Single combined receipt with distinct `service_allocations` & `package_allocations`; `total_collected = service + package` | `Phase71UnifiedPaymentAndReceiptTest::test_dcc_checkout_package_only_and_combined_service_plus_package`, `test_combined_patient_checkout_supports_multi_service_and_multi_package_in_one_receipt` |
| Full | Partial | Single combined receipt; `remaining_service_balance = 0`, `remaining_package_balance > 0` | `Phase71UnifiedPaymentAndReceiptTest::test_combined_patient_checkout_supports_multi_service_and_multi_package_in_one_receipt` |
| Partial | Full | Single combined receipt; `remaining_service_balance > 0`, package `COMPLETED` | `Phase71UnifiedPaymentAndReceiptTest::test_combined_patient_checkout_supports_multi_service_and_multi_package_in_one_receipt` |
| Full | Full | Single combined receipt; `PAID IN FULL`, both remaining balances `0` | Supported by `CompleteClinicalEncounterAction` & `BillingInvoiceController::patientCheckout` |
| Multiple Services | Multiple Packages | Single combined receipt with N `service_allocations` + M `package_allocations` in one atomic transaction | `Phase71UnifiedPaymentAndReceiptTest::test_combined_patient_checkout_supports_multi_service_and_multi_package_in_one_receipt` |
| Empty (0 / 0) on Checkout | Empty (0 / 0) on Checkout | Rejected with `422` validation error | `Phase71UnifiedPaymentAndReceiptTest::test_combined_checkout_rejects_empty_allocations` |
