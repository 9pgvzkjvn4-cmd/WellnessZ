\set ON_ERROR_STOP on
\pset footer off
SET client_min_messages = warning;
DROP TABLE IF EXISTS pg_temp.v;
CREATE TEMP TABLE v (check_id text, result text CHECK (result IN ('PASS', 'FAIL', 'SKIP')), check_name text, detail text);
CREATE OR REPLACE FUNCTION pg_temp.chk(p_id text, p_name text, p_ok boolean, p_detail text DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$ INSERT INTO pg_temp.v VALUES (p_id, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' END, p_name, p_detail) $$;
CREATE OR REPLACE FUNCTION pg_temp.skip(p_id text, p_name text, p_detail text) RETURNS void
LANGUAGE sql AS $$ INSERT INTO pg_temp.v VALUES (p_id, 'SKIP', p_name, p_detail) $$;
\o /dev/null
SELECT mat.clear_context();
