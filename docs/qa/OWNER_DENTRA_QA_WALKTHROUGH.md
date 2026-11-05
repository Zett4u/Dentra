# OWNER'S DENTRA V2 QA LAB WALKTHROUGH & ACCEPTANCE GUIDE
## Hands-On Script for DCC, Odontogram, Digital Index Card, and POS Checkout

> **Audience:** System Owner, Lead Clinical Evaluator, QA Engineers  
> **Environment:** Staging / Local QA Test Lab (`http://localhost:8000` or `https://clinicstaging.xoftwarex.com`)  
> **Prerequisite:** Run `php artisan dentra:qa-fixtures --scenario=all` before starting.

---

## 1. Credentials & Test Clinic Identities

All synthetic accounts use the standard test lab credential secret: `DentraQALab2026!`

| Clinic / Role | Email Identity | Authorized Scope | Starting Entry URL |
| :--- | :--- | :--- | :--- |
| **QA-CLINIC-02 (Pro Flagship)**<br>Clinic Administrator | `admin.pro@synthetic.xoftware.internal` | Org Owner / Full Admin | `/app/foundation` |
| **QA-CLINIC-02 (Pro Flagship)**<br>Attending Dentist | `doctor.pro@synthetic.xoftware.internal` | Verified Doctor (`PRC-PRO-2002`) | `/app/dcc` |
| **QA-CLINIC-02 (Pro Flagship)**<br>Clinic Receptionist | `staff.pro@synthetic.xoftware.internal` | Front Desk / Staff | `/app/staff/dashboard` |
| **QA-CLINIC-11 (Multi-Branch)**<br>Makati Branch Dentist | `doctor.makati@synthetic.xoftware.internal` | Makati Hub Only | `/app/dcc` |
| **QA-CLINIC-11 (Multi-Branch)**<br>Ortigas Branch Dentist | `doctor.ortigas@synthetic.xoftware.internal` | Ortigas Hub Only | `/app/dcc` |
| **QA-CLINIC-12 (Multi-Tenant)**<br>Traveling Specialist | `dr.rodriguez@synthetic.xoftware.internal` | Starter Clinic & Pro Clinic | `/app/dcc` |

---

## 2. Test Journey 1: DCC, Live Odontogram & View Mode Toggling

**Goal:** Verify interactive tooth charting, split-view mode switching, and live synchronization with the treatment ledger.

1. **Sign in as Doctor Pro:**
   - Navigate to `/login`.
   - Enter `doctor.pro@synthetic.xoftware.internal` and continue via Central authentication.
   - Land directly on Dental Chair Control (`/app/dcc`).
2. **Inspect Dental Chair Status:**
   - Observe **Chair 1** is in **OCCUPIED** state with patient **Beatrice Alonzo** (`CHART-PRO-002`).
   - Click **"Open Clinical Workspace"** on Chair 1.
3. **Test the Tri-Mode View Switcher:**
   - Look at the top of the clinical canvas for the view mode pill buttons:
     - `[ 🔀 Split View (Both) ]`
     - `[ 🦷 Graphical Odontogram ]`
     - `[ 📋 Legacy Digital Index Card ]`
   - Click `[ 🦷 Graphical Odontogram ]`:
     - The workspace transitions to a full-width 32-tooth anatomical odontogram.
     - Notice tooth **#11** is highlighted with active caries finding.
     - Click tooth **#16** (Upper right first molar): The tooth inspector drawer opens on the right.
     - Add finding: Condition: `Calculus / Plaque`, Severity: `Mild`. Click **"Save Finding"**.
     - Verify tooth #16 turns yellow on the interactive SVG canvas.
   - Click `[ 📋 Legacy Digital Index Card ]`:
     - The odontogram hides and the full 11-column tabular index card expands.
     - Verify both draft procedures are listed without duplicate line items.
   - Click `[ 🔀 Split View (Both) ]`:
     - Both the visual odontogram canvas and the spreadsheet ledger display side-by-side.

---

## 3. Test Journey 2: Doctor POS Checkout Payment Recording

**Goal:** Complete an encounter with draft charges, collect an initial cash payment, verify invoice balance, and generate an official receipt.

1. **Review Billable Procedures in Workspace:**
   - Procedure 1: *Composite Restoration (FDI #11)* — Fee: ₱1,500.00, Disc: ₱200.00, Net: ₱1,300.00
   - Procedure 2: *Comprehensive Dental Consultation* — Fee: ₱1,000.00, Disc: ₱100.00, Net: ₱900.00
   - **Total Billed:** ₱2,200.00 | **Total Paid:** ₱0.00 | **Balance Due:** ₱2,200.00
2. **Discharge & Collect First Payment:**
   - Click the green **"Complete & Discharge Patient"** button.
   - In the modal, select Follow-up Decision: `[ No Follow-Up Needed ]`.
   - In the **POS Payment Collection** section:
     - Enter Payment Amount: `1000.00`
     - Tender Method: `Cash`
     - Reference Number: `CASH-REC-1001`
   - Click **"Finalize & Complete Visit"**.
3. **Verify Immediate Outcomes:**
   - The dental chair in DCC is automatically released back to `AVAILABLE`.
   - The queue ticket is marked `DONE`.
   - An official receipt modal opens displaying:
     - Invoice Number: `INV-YYYYMMDD-XXXX`
     - Total Billed: `₱2,200.00`
     - Amount Paid: `₱1,000.00`
     - Balance Remaining: `₱1,200.00`
     - Status: `PARTIALLY PAID`
   - Click **"Print Receipt"**: Browser native print preview dialog launches.
   - Click **"Email Receipt"**: Receipt dispatches to `beatrice.alonzo@synthetic.test` via `ClinicalReceiptMail` without exposing sensitive medical notes.

---

## 4. Test Journey 3: Secondary Settlement & Final Balance Closure

**Goal:** Record final settlement payment, verify overpayment protection, and close the invoice balance to ₱0.00.

1. **Navigate to Billing:**
   - In the sidebar, click **Billing & Invoices** (`/app/billing`).
   - Open the invoice created in Journey 2 (Balance Due: ₱1,200.00).
2. **Test Overpayment Rejection (Negative Test):**
   - Click **"Record Payment"**.
   - Enter Amount: `1500.00` (exceeds balance of ₱1,200).
   - Click Submit: System rejects with error `"Payment amount (₱1,500.00) exceeds outstanding balance (₱1,200.00)"`.
3. **Test Replay Protection (Negative Test):**
   - Enter Amount: `1200.00`, Method: `Cash`, Reference: `CASH-REC-1001` (already used in Journey 2).
   - Click Submit: System rejects with error `"Duplicate transaction: Reference number 'CASH-REC-1001' has already been processed"`.
4. **Complete Authoritative Settlement:**
   - Enter Amount: `1200.00`, Method: `GCash`, Reference: `GCASH-SETTLE-2002`.
   - Click Submit: Payment records successfully.
   - Verify Invoice Status flips to `PAID IN FULL`.
   - Balance Due updates to `₱0.00`.
   - Payment history lists both transactions chronologically:
     - Transaction 1: ₱1,000.00 (Cash)
     - Transaction 2: ₱1,200.00 (GCash)

---

## 5. Test Journey 4: Branch Isolation & Cross-Tenant Privacy

**Goal:** Confirm that multi-branch and multi-clinic barriers are strictly enforced.

1. **Cross-Branch Separation (QA-CLINIC-11):**
   - Log in as `doctor.makati@synthetic.xoftware.internal`.
   - Verify patient directory only lists Makati patients (*Christian Torres*).
   - Attempt to access Ortigas patient (*Stephanie Villanueva*): Request is denied fail-closed.
2. **Multi-Organization Switching (QA-CLINIC-12):**
   - Log in as `dr.rodriguez@synthetic.xoftware.internal`.
   - Switch between **Apex Dental Starter** and **Apex Dental Pro**.
   - Verify clinic dashboards, patients, and financial balances update completely without cross-pollination.
