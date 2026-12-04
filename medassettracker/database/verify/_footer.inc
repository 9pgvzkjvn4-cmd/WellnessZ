\o
SELECT result, check_id, check_name, coalesce(detail, '') AS detail FROM pg_temp.v ORDER BY check_id;
SELECT count(*) FILTER (WHERE result = 'PASS') AS pass, count(*) FILTER (WHERE result = 'FAIL') AS fail,
       count(*) FILTER (WHERE result = 'SKIP') AS skip FROM pg_temp.v;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_temp.v WHERE result = 'FAIL') THEN
    RAISE EXCEPTION 'VERIFY FAILED: % check(s) failed', (SELECT count(*) FROM pg_temp.v WHERE result = 'FAIL');
  END IF;
  RAISE NOTICE 'VERIFY PASSED';
END $$;
