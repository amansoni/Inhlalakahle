export type AppUserRole = 'chw' | 'supervisor' | 'specialist' | 'program_manager';
export type AllRoleGroups = AppUserRole | 'patient_sms_ussd';

export type PermissionKey =
  | 'households:manage_own'
  | 'screenings:submit_own'
  | 'screenings:view_own'
  | 'screenings:view_supervised'
  | 'tasks:view_own'
  | 'tasks:view_supervised'
  | 'tasks:reassign_supervised'
  | 'tasks:view_escalated_or_referred'
  | 'alerts:review_and_escalate'
  | 'referrals:initiate'
  | 'referrals:confirm_pending'
  | 'referrals:clinical_close_loop'
  | 'supervision:submit_report'
  | 'analytics:view_supervised'
  | 'analytics:view_district_anonymized'
  | 'admin:manage_users'
  | 'admin:export_anonymized'
  | 'admin:configure_program'
  | 'sms_ussd:patient_channel_only';

export interface RoleDefinition {
  id: AllRoleGroups;
  label: string;
  connectivityMode: 'offline-first' | 'offline-capable' | 'online-required' | 'sms-ussd-only';
  appLoginAllowed: boolean;
  appearsInUserDirectory: boolean;
  dataVisibility: string;
  permissions: PermissionKey[];
  restrictions: string[];
}

export const ROLES_CONFIG: Record<AllRoleGroups, RoleDefinition> = {
  chw: {
    id: 'chw',
    label: 'Community Health Worker (CHW)',
    connectivityMode: 'offline-first',
    appLoginAllowed: true,
    appearsInUserDirectory: true,
    dataVisibility: 'Only assigned households, patients, screenings, referrals, and tasks for own CHW code.',
    permissions: [
      'households:manage_own',
      'screenings:submit_own',
      'screenings:view_own',
      'tasks:view_own',
      'referrals:initiate',
    ],
    restrictions: [
      'Cannot view other CHWs patients or tasks',
      'Cannot view aggregate supervisor or district reports',
      'Cannot manage users or export data',
    ],
  },
  supervisor: {
    id: 'supervisor',
    label: 'CHW Supervisor',
    connectivityMode: 'offline-capable',
    appLoginAllowed: true,
    appearsInUserDirectory: true,
    dataVisibility: 'Only CHWs under direct supervision and those CHWs screenings, tasks, alerts, and referrals.',
    permissions: [
      'screenings:view_supervised',
      'tasks:view_supervised',
      'tasks:reassign_supervised',
      'alerts:review_and_escalate',
      'referrals:confirm_pending',
      'supervision:submit_report',
      'analytics:view_supervised',
    ],
    restrictions: [
      'Cannot export system-wide anonymized datasets',
      'Cannot create, edit, or delete user accounts or role assignments',
    ],
  },
  specialist: {
    id: 'specialist',
    label: 'Mental Health Specialist',
    connectivityMode: 'online-required',
    appLoginAllowed: true,
    appearsInUserDirectory: true,
    dataVisibility: 'Only confirmed referred cases, escalated risk alerts, and associated clinical notes.',
    permissions: [
      'tasks:view_escalated_or_referred',
      'referrals:clinical_close_loop',
    ],
    restrictions: [
      'Requires active internet connection for clinical review and loop closure',
      'Does not conduct routine community screenings',
      'Cannot browse unreferred households or general CHW caseloads',
    ],
  },
  program_manager: {
    id: 'program_manager',
    label: 'Program Manager / District Health Officer',
    connectivityMode: 'online-required',
    appLoginAllowed: true,
    appearsInUserDirectory: true,
    dataVisibility: 'Aggregate and anonymized district metrics plus user account and program configuration.',
    permissions: [
      'analytics:view_district_anonymized',
      'admin:manage_users',
      'admin:export_anonymized',
      'admin:configure_program',
    ],
    restrictions: [
      'Requires active internet connection for admin and district exports',
      'Does not enter patient-level screening data',
      'Cannot browse client PII in aggregate exports',
    ],
  },
  patient_sms_ussd: {
    id: 'patient_sms_ussd',
    label: 'Patient / Caregiver / Community Member',
    connectivityMode: 'sms-ussd-only',
    appLoginAllowed: false,
    appearsInUserDirectory: false,
    dataVisibility: 'No app browsing; stateless SMS message thread or single USSD session only.',
    permissions: ['sms_ussd:patient_channel_only'],
    restrictions: [
      'No app login or authenticated permissions',
      'Must never appear in the app user directory',
      'Interactions match to assigned CHW caseload automatically',
    ],
  },
};

export interface AppSessionProfile {
  uid: string;
  email: string;
  displayName: string;
  role: AppUserRole;
  chwCode: string;
  supervisedChws: string[];
  active: boolean;
}

export function hasPermission(role: AppUserRole, permission: PermissionKey): boolean {
  return ROLES_CONFIG[role].permissions.includes(permission);
}
