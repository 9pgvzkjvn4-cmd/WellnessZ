-- SmartAudit Desktop: read-only account on an Oracle replica (Active Data Guard standby or a
-- reporting copy), e.g. Oracle Health / Oracle EBS SCM. Run as a DBA. Replace APPS / MILL with the
-- owning schemas; grant SELECT only on the objects SmartAudit needs (see the vendor template).
CREATE USER SMARTAUDIT_RO IDENTIFIED BY "<set-by-DBA>" PROFILE DEFAULT ACCOUNT UNLOCK;
GRANT CREATE SESSION TO SMARTAUDIT_RO;

-- One line per table or view in the vendor template (never GRANT SELECT ANY TABLE):
-- GRANT SELECT ON APPS.MTL_SYSTEM_ITEMS_B TO SMARTAUDIT_RO;
-- GRANT SELECT ON APPS.MTL_MATERIAL_TRANSACTIONS TO SMARTAUDIT_RO;
-- GRANT SELECT ON APPS.AP_INVOICE_LINES_ALL TO SMARTAUDIT_RO;
-- GRANT SELECT ON MILL.ENCOUNTER TO SMARTAUDIT_RO;
-- GRANT SELECT ON MILL.CHARGE TO SMARTAUDIT_RO;
-- Check: only CREATE SESSION and SELECT.
SELECT privilege FROM dba_sys_privs WHERE grantee = 'SMARTAUDIT_RO';
SELECT DISTINCT privilege FROM dba_tab_privs WHERE grantee = 'SMARTAUDIT_RO';
