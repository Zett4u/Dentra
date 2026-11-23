import React from 'react';
import PatientPackageTab from '@/Components/Clinical/PatientPackageTab';
import type { PatientProfileRecord } from '@/types/inertia';

export interface PackageTabProps {
    patient: PatientProfileRecord;
    isReadOnly?: boolean;
    onPaymentRecorded?: () => void;
}

export const PackageTab: React.FC<PackageTabProps> = ({
    patient,
    isReadOnly = false,
    onPaymentRecorded,
}) => {
    return (
        <div className="space-y-4" data-testid="profile-package-tab">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-3.5 sm:p-5">
                <PatientPackageTab
                    patientId={patient.id}
                    patientName={patient.full_name_formatted}
                    isReadOnly={isReadOnly}
                    onPaymentRecorded={onPaymentRecorded}
                />
            </div>
        </div>
    );
};
