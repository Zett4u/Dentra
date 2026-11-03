<?php

namespace Database\Seeders;

use App\Models\ProcedureTemplate;
use App\Models\Tenant;
use Illuminate\Database\Seeder;

class ProcedureTemplateSeeder extends Seeder
{
    /**
     * Seed Legacy V1 standard procedure templates for all active tenants.
     */
    public function run(): void
    {
        $tenants = Tenant::where('status', 'active')->get();

        $defaults = [
            [
                'trigger_keyword' => 'ext',
                'finding_text' => 'Tooth extraction performed successfully. Gauze pack placed.',
                'default_fee' => 1500.00,
                'clinical_summary' => 'Extraction completed without complications. Patient instructed on post-op care.',
                'tooth_number_hint' => null,
                'sort_order' => 1,
            ],
            [
                'trigger_keyword' => 'clean',
                'finding_text' => 'Oral prophylaxis performed. Supragingival scaling and polishing.',
                'default_fee' => 1000.00,
                'clinical_summary' => 'Full-mouth prophylaxis completed. Good oral hygiene reinforced.',
                'tooth_number_hint' => null,
                'sort_order' => 2,
            ],
            [
                'trigger_keyword' => 'consult',
                'finding_text' => 'Dental consultation. Patient chief complaint noted.',
                'default_fee' => 500.00,
                'clinical_summary' => 'Patient seen for initial consultation. Treatment plan discussed.',
                'tooth_number_hint' => null,
                'sort_order' => 3,
            ],
            [
                'trigger_keyword' => 'fill',
                'finding_text' => 'Tooth-colored composite restoration placed.',
                'default_fee' => 1200.00,
                'clinical_summary' => 'Composite restoration completed. Patient instructed to avoid hard foods for 24 hours.',
                'tooth_number_hint' => null,
                'sort_order' => 4,
            ],
            [
                'trigger_keyword' => 'rct',
                'finding_text' => 'Root canal treatment initiated/completed.',
                'default_fee' => 6000.00,
                'clinical_summary' => 'Endodontic treatment completed. Temporized/permanently restored.',
                'tooth_number_hint' => null,
                'sort_order' => 5,
            ],
            [
                'trigger_keyword' => 'xray',
                'finding_text' => 'Periapical radiograph taken.',
                'default_fee' => 300.00,
                'clinical_summary' => null,
                'tooth_number_hint' => null,
                'sort_order' => 6,
            ],
            [
                'trigger_keyword' => 'impla',
                'finding_text' => 'Dental implant procedure performed.',
                'default_fee' => 35000.00,
                'clinical_summary' => 'Implant placed surgically. Post-op care instructions provided.',
                'tooth_number_hint' => null,
                'sort_order' => 7,
            ],
            [
                'trigger_keyword' => 'ortho',
                'finding_text' => 'Orthodontic adjustment performed.',
                'default_fee' => 800.00,
                'clinical_summary' => 'Braces adjustment completed. Next appointment in 4 weeks.',
                'tooth_number_hint' => null,
                'sort_order' => 8,
            ],
            [
                'trigger_keyword' => 'crown',
                'finding_text' => 'Dental crown preparation/cementation.',
                'default_fee' => 8000.00,
                'clinical_summary' => 'Crown procedure completed. Occlusion checked and adjusted.',
                'tooth_number_hint' => null,
                'sort_order' => 9,
            ],
            [
                'trigger_keyword' => 'temp',
                'finding_text' => 'Temporary restoration placed.',
                'default_fee' => 500.00,
                'clinical_summary' => 'Temporary filling placed. Patient to return for permanent restoration.',
                'tooth_number_hint' => null,
                'sort_order' => 10,
            ],
        ];

        foreach ($tenants as $tenant) {
            \App\Context\TenantContext::set(new \App\Context\TenantContext(
                tenantId: (int) $tenant->id,
                tenantSlug: (string) $tenant->slug,
                tenantName: (string) $tenant->name,
                status: (string) $tenant->status,
                userId: 0,
                role: 'admin',
                timezone: (string) ($tenant->timezone ?? 'Asia/Manila'),
                currency: (string) ($tenant->currency ?? 'PHP'),
                tenant: $tenant
            ));

            foreach ($defaults as $def) {
                ProcedureTemplate::firstOrCreate(
                    [
                        'tenant_id' => $tenant->id,
                        'trigger_keyword' => $def['trigger_keyword'],
                        'doctor_id' => null,
                    ],
                    array_merge($def, ['tenant_id' => $tenant->id])
                );
            }
        }
    }
}
