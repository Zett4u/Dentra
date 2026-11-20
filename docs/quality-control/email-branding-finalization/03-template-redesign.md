# 03 — Unified Dental Clinic Email Design System

## 1. Design System Specification
The transactional email templates have been unified under a professional, responsive dental clinic aesthetic:

- **Master Layout**: `resources/views/emails/layouts/master.blade.php`
- **Primary Color**: Deep Clinical Navy (`#122a50`) for banners, primary buttons, and authoritative branding.
- **Accent Color**: Restrained Luxury Gold (`#c5a059`) for header borders, badges, and focal dividers.
- **Surface / Background**: Clean white (`#ffffff`) for card content, bordered on a neutral slate canvas (`#f8fafc`).
- **Typography**: Native sans-serif stack (`system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`) with optimal line height (1.6) and high-contrast text (`#0f172a` headings, `#334155` body, `#64748b` labels).
- **Responsiveness**: Fluid 600px container table using inline CSS and media queries (`@media only screen and (max-width: 600px)`) ensuring flawless rendering in Apple Mail, Outlook, Gmail, and mobile clients.

## 2. Master Template Structure
```text
+-------------------------------------------------------------+
| Canvas: #f8fafc                                             |
|   +-------------------------------------------------------+ |
|   | HEADER (Navy: #122a50)                                | |
|   | Optional Clinic Logo                                  | |
|   | CLINIC NAME (20px, Bold, #ffffff)                     | |
|   | Branch Name (13px, #cbd5e1)                           | |
|   +-------------------------------------------------------+ |
|   | GOLD ACCENT BAR (3px, #c5a059)                        | |
|   +-------------------------------------------------------+ |
|   | BODY CARD (#ffffff)                                   | |
|   | Heading: 20px Bold (#0f172a)                          | |
|   | Greeting: Hello [Patient First Name],                 | |
|   | Intro Message: Clear, clinic-centered notification    | |
|   |                                                       | |
|   | +---------------------------------------------------+ | |
|   | | SUMMARY / DETAILS TABLE (#f8fafc)                 | | |
|   | | Schedule: Friday, Nov 27 • 10:00 AM               | | |
|   | | Dentist: Dr. Clara Bautista                       | | |
|   | | Service: Consultation                             | | |
|   | +---------------------------------------------------+ | |
|   |                                                       | |
|   | [ CTA BUTTON: #122a50 / Gold Hover ]                  | |
|   |                                                       | |
|   | Footer Note / Rescheduling Guidance                   | |
|   |                                                       | |
|   | SIGNATORY DIVIDER                                     | |
|   | Warm regards,                                         | |
|   | [Clinic Name]                                         | |
|   | [Branch Name]                                         | |
|   +-------------------------------------------------------+ |
|   | CLINIC FOOTER (#f8fafc)                               | |
|   | Clinic Name                                           | |
|   | Address (only if configured on branch/tenant)         | |
|   | Phone • Email (only if configured)                    | |
|   | Confidential Clinical Communication Notice            | |
|   | © 2026 [Clinic Name]. All rights reserved.            | |
|   +-------------------------------------------------------+ |
+-------------------------------------------------------------+
```

## 3. Template Implementation Matrix
1. **Clinic Transactional Base**:
   - HTML: `resources/views/emails/clinic_transactional.blade.php`
   - Text: `resources/views/emails/clinic_transactional_text.blade.php`
2. **Appointment Confirmation**:
   - HTML: `resources/views/emails/appointment_confirmation.blade.php`
   - Text: `resources/views/emails/appointment_confirmation_text.blade.php`
3. **Clinical Encounter & Billing Receipt**:
   - HTML: `resources/views/emails/clinical_receipt.blade.php`
   - Text: `resources/views/emails/clinical_receipt_text.blade.php`

## 4. Plain-Text Alternative Fallbacks
To maximize deliverability and comply with anti-spam standards (RFC 2046 MIME multipart/alternative), all transactional mailables now pair their HTML view with a matching `.blade.php` plain-text template via Laravel's `Content(view: ..., text: ...)`.
Plain-text views format structured tables as indented key-value pairs, provide un-obscured direct links, and include the identical clinic signatory and confidentiality notice.
