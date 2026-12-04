-- =============================================================================
-- V1_2  Stage S1 - location hierarchy, per-site settings, site-scoped access
--        (E06-01, E06-02, E06-05, E06-06)
-- country -> region -> site -> building -> floor -> room
-- =============================================================================

CREATE TABLE mat.region (
  id            bigserial PRIMARY KEY,
  tenant_id     bigint NOT NULL REFERENCES mat.tenant(id),
  country_code  char(2) NOT NULL REFERENCES mat.country(code),
  code          text NOT NULL,
  name          text NOT NULL,
  UNIQUE (tenant_id, code)
);
SELECT mat.enable_tenant_rls('mat.region');

CREATE TABLE mat.site (
  id               bigserial PRIMARY KEY,
  tenant_id        bigint NOT NULL REFERENCES mat.tenant(id),
  region_id        bigint REFERENCES mat.region(id),
  code             text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{2,20}$'),
  name             text NOT NULL,
  site_type        text NOT NULL CHECK (site_type IN ('HOSPITAL', 'CLINIC', 'REMOTE', 'MOBILE', 'OFFSHORE',
                                                      'LABORATORY', 'WAREHOUSE')),
  country_code     char(2) NOT NULL REFERENCES mat.country(code),
  time_zone        text NOT NULL,                  -- IANA id, validated by trigger
  currency_code    char(3) NOT NULL,
  languages        text[] NOT NULL DEFAULT '{en}',
  local_regulator  text REFERENCES mat.registration_authority(code),
  working_week     text NOT NULL DEFAULT 'MON-FRI',
  address          text,
  latitude         numeric(9,6),
  longitude        numeric(9,6),
  active           boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE INDEX site_tenant_country_ix ON mat.site (tenant_id, country_code);
CREATE TRIGGER site_touch BEFORE UPDATE ON mat.site FOR EACH ROW EXECUTE FUNCTION mat.touch_updated_at();

CREATE FUNCTION mat.validate_time_zone() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.time_zone)
     OR NEW.time_zone !~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+)+$' THEN
    RAISE EXCEPTION 'invalid IANA time zone: %', NEW.time_zone USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER site_tz_check BEFORE INSERT OR UPDATE OF time_zone ON mat.site
  FOR EACH ROW EXECUTE FUNCTION mat.validate_time_zone();

SELECT mat.enable_tenant_rls('mat.site');
SELECT mat.enable_site_scope('mat.site', 'id');
SELECT mat.enable_row_audit('mat.site');

CREATE TABLE mat.building (
  id         bigserial PRIMARY KEY,
  tenant_id  bigint NOT NULL REFERENCES mat.tenant(id),
  site_id    bigint NOT NULL REFERENCES mat.site(id),
  code       text NOT NULL,
  name       text NOT NULL,
  UNIQUE (site_id, code)
);
SELECT mat.enable_tenant_rls('mat.building');
SELECT mat.enable_site_scope('mat.building');

CREATE TABLE mat.floor (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  site_id      bigint NOT NULL REFERENCES mat.site(id),
  building_id  bigint NOT NULL REFERENCES mat.building(id),
  code         text NOT NULL,
  name         text NOT NULL,
  level_no     integer,
  UNIQUE (building_id, code)
);
SELECT mat.enable_tenant_rls('mat.floor');
SELECT mat.enable_site_scope('mat.floor');

CREATE TABLE mat.room (
  id         bigserial PRIMARY KEY,
  tenant_id  bigint NOT NULL REFERENCES mat.tenant(id),
  site_id    bigint NOT NULL REFERENCES mat.site(id),
  floor_id   bigint REFERENCES mat.floor(id),
  code       text NOT NULL,
  name       text NOT NULL,
  room_type  text,
  qr_token   uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,   -- E06-05 tenant-safe opaque id
  active     boolean NOT NULL DEFAULT true,
  UNIQUE (site_id, code)                                         -- room codes unique within a site
);
SELECT mat.enable_tenant_rls('mat.room');
SELECT mat.enable_site_scope('mat.room');

-- E06-06: site assignment per user; app_user.all_sites grants network-wide access
CREATE TABLE mat.user_site (
  user_id    bigint NOT NULL REFERENCES mat.app_user(id) ON DELETE CASCADE,
  site_id    bigint NOT NULL REFERENCES mat.site(id),
  tenant_id  bigint NOT NULL REFERENCES mat.tenant(id),
  PRIMARY KEY (user_id, site_id)
);
SELECT mat.enable_tenant_rls('mat.user_site');
SELECT mat.enable_row_audit('mat.user_site');

-- Sites a user may see (used by the application when setting the actor context)
CREATE FUNCTION mat.auth_user_sites(p_user bigint) RETURNS SETOF bigint
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE v_prev text;
BEGIN
  v_prev := mat._push_platform();
  RETURN QUERY SELECT site_id FROM mat.user_site WHERE user_id = p_user ORDER BY site_id;
  PERFORM mat._pop_platform(v_prev);
END $$;

-- Label print log (rooms and assets), reprints audited (E06-05, E10-02)
CREATE TABLE mat.label_print_log (
  id          bigserial PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES mat.tenant(id),
  entity      text NOT NULL CHECK (entity IN ('ROOM', 'ASSET')),
  entity_id   bigint NOT NULL,
  label_size  text NOT NULL,
  reprint     boolean NOT NULL DEFAULT false,
  printed_by  bigint,
  printed_at  timestamptz NOT NULL DEFAULT now()
);
SELECT mat.enable_tenant_rls('mat.label_print_log');
SELECT mat.enable_row_audit('mat.label_print_log');
