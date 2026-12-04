import { describe, expect, it } from 'vitest';
import { canOpen, isPatientOnly, mayPreviewAsRole, navFor, PREVIEW_ROLES, roleLabel } from './roles';

const keys = (roles: string[]) => navFor(roles).map(i => i.key);

describe('role-based navigation', () => {
  it('clinicians see the four everyday screens', () => {
    expect(keys(['Clinician'])).toEqual(['home', 'search', 'pathways', 'tools']);
    expect(keys(['Nurse'])).toEqual(['home', 'search', 'pathways', 'tools']);
  });

  it('the department lead also builds, merges, publishes and sees insights', () => {
    expect(keys(['DepartmentLead', 'Clinician'])).toEqual(['home', 'search', 'pathways', 'tools', 'builder', 'updates', 'approvals', 'insights']);
  });

  it('approvers get the approvals queue', () => {
    expect(keys(['ClinicalApprover', 'Clinician'])).toEqual(['home', 'search', 'pathways', 'tools', 'approvals']);
  });

  it('the superadmin gets setup, configuration, insights and audit', () => {
    expect(keys(['OrgSuperAdmin', 'SiteSuperAdmin'])).toEqual(['home', 'search', 'pathways', 'tools', 'builder', 'updates', 'approvals', 'setup', 'config', 'insights', 'audit']);
  });

  it('the patient sees home and their information only', () => {
    expect(keys(['Patient'])).toEqual(['home', 'myInfo']);
    expect(isPatientOnly(['Patient'])).toBe(true);
    expect(isPatientOnly(['Patient', 'Nurse'])).toBe(false);
  });

  it('the platform administrator sees only the console', () => {
    expect(keys(['PlatformAdmin'])).toEqual(['console']);
  });

  it('only leads and superadmins preview as another role, never as platform administrator', () => {
    expect(mayPreviewAsRole(['DepartmentLead'])).toBe(true);
    expect(mayPreviewAsRole(['SiteSuperAdmin'])).toBe(true);
    expect(mayPreviewAsRole(['ClinicalApprover', 'Clinician'])).toBe(false);
    expect(PREVIEW_ROLES).not.toContain('PlatformAdmin');
  });

  it('guards screens and labels roles', () => {
    expect(canOpen(['Clinician'], 'audit')).toBe(false);
    expect(canOpen(['OrgSuperAdmin'], 'audit')).toBe(true);
    expect(canOpen(['Patient'], 'demo')).toBe(true);
    expect(roleLabel('DepartmentLead')).toBe('Department lead');
    expect(roleLabel('Unknown')).toBe('Unknown');
  });
});
