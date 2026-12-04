-- I7_070 Reference data: specialties, roles, knowledge sources and role view rules.
INSERT core.Specialty (SpecialtyCode, Name) VALUES
 ('EMERGENCY',N'Emergency medicine'),('CARDIOLOGY',N'Cardiology'),('PAEDIATRICS',N'Paediatrics'),
 ('MEDICINE',N'Internal medicine'),('ICU',N'Intensive care'),('OBSTETRICS',N'Obstetrics'),
 ('SURGERY',N'General surgery'),('ONCOLOGY',N'Oncology'),('NEUROLOGY',N'Neurology'),
 ('PSYCHIATRY',N'Psychiatry'),('RESPIRATORY',N'Respiratory medicine'),('RENAL',N'Renal medicine'),
 ('ENDOCRINE',N'Endocrinology'),('GERIATRICS',N'Geriatric medicine'),('INFECTIOUS',N'Infectious diseases'),
 ('PRIMARYCARE',N'Primary care');

INSERT core.Role (RoleCode, Name) VALUES
 ('PlatformAdmin',N'Platform administrator'),('OrgSuperAdmin',N'Organisation superadmin'),
 ('SiteSuperAdmin',N'Site superadmin'),('DepartmentLead',N'Department lead'),
 ('ClinicalApprover',N'Clinical approver'),('Clinician',N'Clinician'),('Nurse',N'Nurse'),
 ('Pharmacist',N'Pharmacist'),('Student',N'Student'),('Patient',N'Patient');

INSERT kb.KnowledgeSource (SourceCode, Name, CountryCode, LicenceNote, Url) VALUES
 ('NICE',N'National Institute for Health and Care Excellence','GB',N'NICE content is Crown copyright; reuse outside the UK needs a NICE licence. Sandbox cards are original summaries.',N'https://www.nice.org.uk'),
 ('SIGN',N'Scottish Intercollegiate Guidelines Network','GB',N'Reuse needs permission from Healthcare Improvement Scotland.',N'https://www.sign.ac.uk'),
 ('RCUK',N'Resuscitation Council UK','GB',N'Copyright Resuscitation Council UK; algorithms may not be reproduced without permission.',N'https://www.resus.org.uk'),
 ('RCPCH',N'Royal College of Paediatrics and Child Health','GB',N'Copyright RCPCH; summaries only.',N'https://www.rcpch.ac.uk'),
 ('BTS',N'British Thoracic Society','GB',N'Copyright BTS; reproduction needs permission.',N'https://www.brit-thoracic.org.uk'),
 ('ESC',N'European Society of Cardiology','EU',N'ESC guidelines are copyright ESC; commercial reuse needs a licence.',N'https://www.escardio.org'),
 ('AHA',N'American Heart Association','US',N'Copyright AHA; reuse needs permission.',N'https://www.heart.org'),
 ('ACC',N'American College of Cardiology','US',N'Copyright ACC; reuse needs permission.',N'https://www.acc.org'),
 ('ADA',N'American Diabetes Association','US',N'Standards of Care are copyright ADA.',N'https://diabetes.org'),
 ('GINA',N'Global Initiative for Asthma','INT',N'GINA reports may be used for non-commercial purposes with attribution; commercial use needs a licence.',N'https://ginasthma.org'),
 ('GOLD',N'Global Initiative for Chronic Obstructive Lung Disease','INT',N'GOLD reports need a licence for commercial reproduction.',N'https://goldcopd.org'),
 ('SCCM',N'Society of Critical Care Medicine','US',N'Copyright SCCM; summaries only.',N'https://www.sccm.org'),
 ('ESICM',N'European Society of Intensive Care Medicine','EU',N'Copyright ESICM; summaries only.',N'https://www.esicm.org'),
 ('WHO',N'World Health Organization','INT',N'Most WHO guidance is CC BY-NC-SA 3.0 IGO; check each document.',N'https://www.who.int'),
 ('KDIGO',N'Kidney Disease: Improving Global Outcomes','INT',N'Copyright KDIGO; reuse needs permission.',N'https://kdigo.org'),
 ('ICMR',N'Indian Council of Medical Research','IN',N'Government of India publication; check terms per document.',N'https://www.icmr.gov.in'),
 ('NHM-IN',N'National Health Mission (India) standard treatment guidelines','IN',N'Government of India publication; check terms per document.',N'https://nhm.gov.in'),
 ('MOHAP-AE',N'Ministry of Health and Prevention (UAE)','AE',N'Government publication; check terms per document.',N'https://mohap.gov.ae'),
 ('SCFHS-SA',N'Saudi Commission for Health Specialties','SA',N'Government publication; check terms per document.',N'https://www.scfhs.org.sa'),
 ('NHMRC-AU',N'National Health and Medical Research Council (Australia)','AU',N'Mostly CC BY 4.0; check each guideline.',N'https://www.nhmrc.gov.au'),
 ('CDC',N'Centers for Disease Control and Prevention','US',N'Public domain in the US unless marked otherwise.',N'https://www.cdc.gov'),
 ('ERC',N'European Resuscitation Council','EU',N'Copyright ERC; reproduction needs permission.',N'https://www.erc.edu'),
 ('ILCOR',N'International Liaison Committee on Resuscitation','INT',N'Consensus statements are published open access; check the licence of each article.',N'https://www.ilcor.org');

INSERT kb.RoleViewRule (RoleCode, Section)
SELECT r.RoleCode, s.Section
FROM (VALUES ('OrgSuperAdmin'),('SiteSuperAdmin'),('DepartmentLead'),('ClinicalApprover'),('Clinician')) r(RoleCode)
CROSS JOIN (VALUES ('Dose'),('Administration'),('Monitoring'),('Interactions'),('Evidence'),('PlainLanguage')) s(Section);
INSERT kb.RoleViewRule (RoleCode, Section) VALUES
 ('Nurse','Administration'),('Nurse','Monitoring'),('Nurse','Evidence'),('Nurse','PlainLanguage'),
 ('Pharmacist','Dose'),('Pharmacist','Administration'),('Pharmacist','Interactions'),('Pharmacist','Evidence'),
 ('Student','Evidence'),('Student','Monitoring'),('Student','PlainLanguage'),
 ('Patient','PlainLanguage');
GO
