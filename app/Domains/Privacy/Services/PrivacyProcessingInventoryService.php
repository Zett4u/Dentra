<?php

namespace App\Domains\Privacy\Services;

class PrivacyProcessingInventoryService
{
    /**
     * Comprehensive Processing Inventory per Philippine Data Privacy Act (DPA) & ISO/IEC 27701.
     * Links Data Category -> Purpose -> Activity -> Controller/Processor -> Legal Basis -> Recipients -> Retention -> Controls -> Rights.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getInventory(): array
    {
        return [
            [
                'data_category' => 'PHI (Clinical Records, Diagnoses, Prescriptions)',
                'purpose' => 'Delivery of specialized outpatient healthcare and medical documentation.',
                'activity' => 'Consultations, medical history logging, diagnosis recording, prescription generation.',
                'controller' => 'Clinic Tenant Organization (Licensed Medical Entity)',
                'processor' => 'Xoftware Platform (System SaaS Provider)',
                'legal_basis' => 'Philippine DPA 2012 Sec. 13(e) (Medical treatment & healthcare management).',
                'recipients' => 'Attending physicians, authorized clinic medical staff.',
                'retention' => '7 years minimum clinical record retention (configurable).',
                'controls' => 'AES-256 envelope encryption at rest, HMAC lookup, fail-closed RBAC, Octane context flushing.',
                'rights' => 'Right to Access (Data Export); Right to Erasure conditioned on lawful retention expiry.',
            ],
            [
                'data_category' => 'Patient PII (Name, Contact Details, Birth Date)',
                'purpose' => 'Patient identity verification and appointment communications.',
                'activity' => 'Patient registration, chart numbering, appointment confirmation, interactive reminders.',
                'controller' => 'Clinic Tenant Organization',
                'processor' => 'Xoftware Platform',
                'legal_basis' => 'Philippine DPA 2012 Sec. 12(b) (Contractual necessity & consent).',
                'recipients' => 'Clinic administrative staff, authorized outbound providers (SMS/Email stubs).',
                'retention' => 'Duration of active patient relationship plus statutory claims limitation period.',
                'controls' => 'Envelope encryption, deterministic HMAC searching, PHI-scrubbed notification payloads.',
                'rights' => 'Right to Access, Right to Rectification, Right to Data Portability.',
            ],
            [
                'data_category' => 'Guardian / Delegated Portal Access',
                'purpose' => 'Authorized parental/guardian oversight of minor or dependent patient care.',
                'activity' => 'Portal invitation dispatch, delegation status validation, appointment viewing.',
                'controller' => 'Clinic Tenant Organization',
                'processor' => 'Xoftware Platform',
                'legal_basis' => 'Philippine DPA 2012 Sec. 12(a) (Explicit consent & legal guardianship).',
                'recipients' => 'Verified guardian portal user, attending clinic personnel.',
                'retention' => 'Duration of valid delegation; immediate invalidation upon revocation or expiration.',
                'controls' => 'Single-use hash tokens, explicit status & revoked_at enforcement, tenant isolation.',
                'rights' => 'Right to Revocation at any time.',
            ],
            [
                'data_category' => 'Audit & Security Logs',
                'purpose' => 'System security, intrusion detection, traceability, and regulatory accountability.',
                'activity' => 'Authentication logging, capability resolution tracking, administrative support access logging.',
                'controller' => 'Xoftware Platform & Clinic Organization',
                'processor' => 'Xoftware Platform',
                'legal_basis' => 'Philippine DPA 2012 Sec. 12(f) (Legitimate interest & compliance).',
                'recipients' => 'Security compliance officers, authorized support administrators.',
                'retention' => '3 years minimum for security traceability.',
                'controls' => 'Automated PHI scrubbing, immutable logging channels, SIEM integration format.',
                'rights' => 'Subject to security integrity restrictions.',
            ],
        ];
    }
}
