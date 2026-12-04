-- D01 Development tenant for local work with DevAuth. Applied by --seed-dev only, which the
-- migrator refuses outside Development. Idempotent.
DECLARE @t uniqueidentifier = '00000000-0000-4000-8000-00000000d001';
DECLARE @site uniqueidentifier = '00000000-0000-4000-8000-00000000d002';
EXEC sp_set_session_context @key = N'TenantId', @value = @t;
IF NOT EXISTS (SELECT 1 FROM core.Tenant WHERE TenantId = @t)
BEGIN
    INSERT core.Tenant (TenantId, Code, Name, Status, Tier, CountryCode, TimeZone)
    VALUES (@t, 'dev', N'Development tenant', 'Draft', 'Standard', 'GB', 'Europe/London');
    INSERT core.Site (SiteId, TenantId, Code, Name) VALUES (@site, @t, 'MAIN', N'Main campus');
    INSERT core.SetupSession (TenantId, StepsJson) VALUES (@t, N'{"tenant":true,"tier":true}');
    INSERT core.AppUser (TenantId, UserId, DisplayName, PersonaCode, SiteId)
    SELECT @t, 'dev:' + p.Code, p.Name, p.Code, @site
    FROM (VALUES ('superadmin',N'Dev Superadmin'),('lead',N'Dev Lead'),('approver1',N'Dev Approver 1'),
                 ('approver2',N'Dev Approver 2'),('approver3',N'Dev Approver 3'),('doctor',N'Dev Doctor'),
                 ('nurse',N'Dev Nurse'),('pharmacist',N'Dev Pharmacist'),('patient',N'Dev Patient')) p(Code, Name);
    INSERT core.UserRole (TenantId, UserId, RoleCode)
    SELECT @t, 'dev:' + r.Persona, r.RoleCode
    FROM (VALUES ('superadmin','OrgSuperAdmin'),('superadmin','SiteSuperAdmin'),('lead','DepartmentLead'),('lead','Clinician'),
                 ('approver1','ClinicalApprover'),('approver1','Clinician'),('approver2','ClinicalApprover'),('approver2','Clinician'),
                 ('approver3','ClinicalApprover'),('approver3','Clinician'),('doctor','Clinician'),('nurse','Nurse'),
                 ('pharmacist','Pharmacist'),('patient','Patient')) r(Persona, RoleCode);
END
GO
