import type { StringKey } from '../i18n';

export const Role = {
  PlatformAdmin: 'PlatformAdmin',
  OrgSuperAdmin: 'OrgSuperAdmin',
  SiteSuperAdmin: 'SiteSuperAdmin',
  DepartmentLead: 'DepartmentLead',
  ClinicalApprover: 'ClinicalApprover',
  Clinician: 'Clinician',
  Nurse: 'Nurse',
  Pharmacist: 'Pharmacist',
  Student: 'Student',
  Patient: 'Patient'
} as const;

/** Roles a lead or superadmin can preview a pathway as (never PlatformAdmin). */
export const PREVIEW_ROLES = [
  Role.Clinician,
  Role.Nurse,
  Role.Pharmacist,
  Role.Student,
  Role.Patient,
  Role.ClinicalApprover,
  Role.DepartmentLead
];

const CLINICAL = [
  Role.OrgSuperAdmin, Role.SiteSuperAdmin, Role.DepartmentLead, Role.ClinicalApprover, Role.Clinician, Role.Nurse, Role.Pharmacist, Role.Student
] as string[];

export const has = (roles: string[], ...any: string[]) => roles.some(r => any.includes(r));
export const isSuperAdmin = (roles: string[]) => has(roles, Role.OrgSuperAdmin, Role.SiteSuperAdmin);
export const isLead = (roles: string[]) => has(roles, Role.DepartmentLead);
export const isAuthor = (roles: string[]) => isLead(roles) || isSuperAdmin(roles);
export const isApprover = (roles: string[]) => has(roles, Role.ClinicalApprover);
export const isPlatform = (roles: string[]) => has(roles, Role.PlatformAdmin);
export const isClinical = (roles: string[]) => roles.some(r => CLINICAL.includes(r));
/** A patient who holds no clinical role sees plain language only. */
export const isPatientOnly = (roles: string[]) => has(roles, Role.Patient) && !isClinical(roles);
export const mayPreviewAsRole = (roles: string[]) => isAuthor(roles);

export type NavKey =
  | 'home' | 'search' | 'pathways' | 'tools' | 'builder' | 'updates' | 'approvals' | 'setup' | 'config' | 'insights' | 'audit'
  | 'console' | 'demo' | 'myInfo';

export interface NavItem {
  key: NavKey;
  path: string;
  label: StringKey;
  icon: string;
}

const ITEMS: Record<NavKey, NavItem> = {
  home: { key: 'home', path: '/', label: 'nav.home', icon: 'home' },
  search: { key: 'search', path: '/search', label: 'nav.search', icon: 'search' },
  pathways: { key: 'pathways', path: '/pathways', label: 'nav.pathways', icon: 'route' },
  tools: { key: 'tools', path: '/tools', label: 'nav.tools', icon: 'tool' },
  builder: { key: 'builder', path: '/builder', label: 'nav.builder', icon: 'edit' },
  updates: { key: 'updates', path: '/updates', label: 'nav.updates', icon: 'refresh' },
  approvals: { key: 'approvals', path: '/approvals', label: 'nav.approvals', icon: 'check' },
  setup: { key: 'setup', path: '/setup', label: 'nav.setup', icon: 'flag' },
  config: { key: 'config', path: '/config', label: 'nav.config', icon: 'layers' },
  insights: { key: 'insights', path: '/insights', label: 'nav.insights', icon: 'chart' },
  audit: { key: 'audit', path: '/audit', label: 'nav.audit', icon: 'list' },
  console: { key: 'console', path: '/platform', label: 'nav.console', icon: 'grid' },
  demo: { key: 'demo', path: '/demo', label: 'nav.demo', icon: 'play' },
  myInfo: { key: 'myInfo', path: '/patient', label: 'nav.myInfo', icon: 'user' }
};

/**
 * Navigation by role (brief S5 step 2). Clinician, nurse, pharmacist, student: Home, Search,
 * Pathways, Tools. Department lead: also Builder, Updates, Approvals (to publish) and Insights.
 * Approver: also Approvals. Superadmin: also Setup, Configuration, Insights and Audit. Patient:
 * Home and My information only. Platform administrator: the workspace console.
 */
export function navFor(roles: string[]): NavItem[] {
  if (isPlatform(roles)) return [ITEMS.console];
  if (isPatientOnly(roles)) return [ITEMS.home, ITEMS.myInfo];
  const keys: NavKey[] = ['home', 'search', 'pathways', 'tools'];
  if (isAuthor(roles)) keys.push('builder', 'updates');
  if (isAuthor(roles) || isApprover(roles)) keys.push('approvals');
  if (isSuperAdmin(roles)) keys.push('setup', 'config');
  if (isAuthor(roles)) keys.push('insights');
  if (isSuperAdmin(roles)) keys.push('audit');
  return keys.map(k => ITEMS[k]);
}

/** Can this set of roles open the screen behind a nav key? (The server decides again.) */
export function canOpen(roles: string[], key: NavKey): boolean {
  if (key === 'demo') return true;
  return navFor(roles).some(i => i.key === key);
}

export function roleLabel(role: string): string {
  const labels: Record<string, string> = {
    OrgSuperAdmin: 'Organisation superadmin', SiteSuperAdmin: 'Site superadmin', DepartmentLead: 'Department lead',
    ClinicalApprover: 'Clinical approver', Clinician: 'Clinician (doctor)', Nurse: 'Nurse', Pharmacist: 'Pharmacist',
    Student: 'Student', Patient: 'Patient', PlatformAdmin: 'Platform administrator'
  };
  return labels[role] ?? role;
}
