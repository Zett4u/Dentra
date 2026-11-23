export interface DoctorClinicalActivity {
    openEncounters: number;
    todayAppointments: number;
    activeQueue: number;
    pendingConfirmations: number;
    alertsCount: number;
}

export interface DoctorActiveEncounter {
    id: number;
    patient_id: number;
    patient_name: string;
    chart_number: string;
    status: string;
    visit_type: string;
    chief_complaint: string;
    started_at: string | null;
    has_medical_alerts: boolean;
    workspace_url: string;
}

export interface DoctorAppointmentItem {
    id: number;
    patient_id: number;
    patient_name: string;
    chart_number: string;
    status: string;
    time_label: string;
    scheduling_type: string;
    has_medical_alerts: boolean;
    workspace_url: string;
}

export interface DoctorClinicalTasks {
    openVisitsWithoutNotes: number;
    pendingConfirmations: number;
    isVerifiedDoctor: boolean;
}

export interface DoctorFollowUpItem {
    id: number;
    patient_id: number;
    patient_name: string;
    chart_number: string;
    type: string;
    status: string;
    due_date: string;
}

export interface DoctorExperienceData {
    clinicalActivity: DoctorClinicalActivity;
    activeEncounters: DoctorActiveEncounter[];
    todayAppointments: DoctorAppointmentItem[];
    clinicalTasks: DoctorClinicalTasks;
    followUpResponsibilities: DoctorFollowUpItem[];
}

export interface ReceptionistAppointmentOverview {
    totalToday: number;
    confirmed: number;
    waiting: number;
    inConsultation: number;
    completed: number;
    walkIns: number;
}

export interface ReceptionistWaitingPatient {
    id: number;
    queue_code: string;
    patient_id: number;
    patient_name: string;
    chart_number: string;
    wait_minutes: number;
    doctor_name: string;
    is_walk_in: boolean;
    status: string;
}

export interface ReceptionistArrivalItem {
    id: number;
    queue_code: string;
    patient_id: number;
    patient_name: string;
    chart_number: string;
    status: string;
    is_walk_in: boolean;
    check_in_time: string;
    doctor_name: string;
}

export interface ReceptionistSchedulingTasks {
    pendingConfirmations: number;
    unassignedWalkIns: number;
}

export interface ReceptionistExperienceData {
    appointmentOverview: ReceptionistAppointmentOverview;
    waitingPatients: ReceptionistWaitingPatient[];
    patientArrivals: ReceptionistArrivalItem[];
    schedulingTasks: ReceptionistSchedulingTasks;
    quickLookupUrl: string;
    receptionWorkspaceUrl: string;
}

export interface AdminAllInOneData {
    clinicName: string;
    totalBranches: number;
    appointments: {
        totalToday: number;
        confirmed: number;
        inClinic: number;
        completed: number;
        cancelled: number;
    };
    patientActivity: {
        totalActivePatients: number;
        newThisMonth: number;
        visitsToday: number;
    };
    staffActivity: {
        totalWorkforce: number;
        verifiedDoctors: number;
        activeBranches: number;
    };
    financialOverview: {
        todayCollected: number;
        formattedTodayCollected: string;
        pendingInvoices: number;
        currency: string;
    };
    operationalTasks: {
        pendingInvitations: number;
        pendingConfirmations: number;
        overdueFollowUps: number;
    };
    followUpWorkload: {
        overdueFollowUps: number;
        pendingConfirmations: number;
    };
}

export interface AdminTeamBasedData {
    activeBranchId: number;
    activeBranchName: string;
    branchesList: Array<{ id: number; name: string }>;
    teamAppointments: {
        todayTotal: number;
        confirmed: number;
        waiting: number;
        inConsultation: number;
        completed: number;
    };
    staffWorkload: {
        branchStaffCount: number;
        activeDoctorsCount: number;
    };
    patientCoordination: {
        waitingQueueCount: number;
        inConsultationCount: number;
        todayWalkIns: number;
    };
    teamResponsibilities: {
        branchPendingConfirmations: number;
        branchFollowUps: number;
    };
    operationalIndicators: {
        branchCollectedToday: number;
        formattedCollectedToday: string;
        doctorStatuses: Array<{
            id: number;
            name: string;
            status: string;
            waiting_count: number;
        }>;
    };
}

import type { OnboardingProgressData } from '@/Components/Admin/types';

export interface AdminAlert {
    id: string;
    severity: 'critical' | 'warning' | 'info';
    title: string;
    description: string;
    action_label?: string;
    href?: string;
}

export interface AdminExperienceData {
    activeMode: 'all_in_one' | 'team_based';
    availableModes: Array<'all_in_one' | 'team_based'>;
    onboarding?: OnboardingProgressData | null;
    alerts?: AdminAlert[];
    allInOne: AdminAllInOneData;
    teamBased: AdminTeamBasedData;
}
