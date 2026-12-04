-- =============================================================================
-- V2_0  Stage S2 - document store metadata, expiry tracking, notifications
--        (E12-01, E12-02, E12-03)
-- =============================================================================

CREATE TABLE mat.document_type (
  code                 text PRIMARY KEY,
  name                 text NOT NULL,
  has_expiry           boolean NOT NULL DEFAULT false,
  default_remind_days  integer[] NOT NULL DEFAULT '{60,30,7}',
  sort_order           integer NOT NULL DEFAULT 0
);
SELECT mat.register_shared('mat.document_type', 'Document types');

CREATE TABLE mat.document (
  id                  bigserial PRIMARY KEY,
  tenant_id           bigint NOT NULL REFERENCES mat.tenant(id),
  document_type_code  text NOT NULL REFERENCES mat.document_type(code),
  title               text NOT NULL,
  entity              text NOT NULL CHECK (entity IN ('ASSET', 'SITE', 'TENANT', 'WORK_ORDER', 'RECALL',
                                                      'DISPOSAL', 'REQUEST', 'TEST_EQUIPMENT', 'CONTRACT')),
  entity_id           bigint NOT NULL,
  site_id             bigint REFERENCES mat.site(id),
  current_version     integer NOT NULL DEFAULT 0,
  expiry_date         date,
  status              text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_by          bigint,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX document_entity_ix ON mat.document (tenant_id, entity, entity_id);
CREATE INDEX document_expiry_ix ON mat.document (tenant_id, expiry_date) WHERE expiry_date IS NOT NULL;
SELECT mat.enable_tenant_rls('mat.document');
SELECT mat.enable_site_scope('mat.document');
SELECT mat.enable_row_audit('mat.document');

CREATE TABLE mat.document_version (
  id               bigserial PRIMARY KEY,
  tenant_id        bigint NOT NULL REFERENCES mat.tenant(id),
  document_id      bigint NOT NULL REFERENCES mat.document(id),
  version          integer NOT NULL,
  storage_backend  text NOT NULL CHECK (storage_backend IN ('FS', 'S3')),
  object_key       text NOT NULL,
  filename         text NOT NULL,
  content_type     text NOT NULL,
  size_bytes       bigint NOT NULL CHECK (size_bytes >= 0),
  sha256           text NOT NULL,
  scan_status      text NOT NULL CHECK (scan_status IN ('CLEAN', 'NOT_SCANNED')),
  uploaded_by      bigint,
  uploaded_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, version)
);
SELECT mat.enable_tenant_rls('mat.document_version');
SELECT mat.enable_row_audit('mat.document_version');

CREATE TABLE mat.notification (
  id             bigserial PRIMARY KEY,
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  user_id        bigint NOT NULL REFERENCES mat.app_user(id) ON DELETE CASCADE,
  channel        text NOT NULL CHECK (channel IN ('EMAIL', 'IN_APP')),
  template_code  text NOT NULL,
  locale         text NOT NULL DEFAULT 'en',
  subject        text NOT NULL,
  body           text NOT NULL,
  link           text,
  status         text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'FAILED', 'READ')),
  error          text,
  attempts       integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  sent_at        timestamptz
);
CREATE INDEX notification_user_ix ON mat.notification (user_id, status, created_at DESC);
CREATE INDEX notification_pending_ix ON mat.notification (status, channel) WHERE status = 'PENDING';
SELECT mat.enable_tenant_rls('mat.notification');

CREATE TABLE mat.notification_pref (
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  user_id        bigint NOT NULL REFERENCES mat.app_user(id) ON DELETE CASCADE,
  template_code  text NOT NULL,
  email          boolean NOT NULL DEFAULT true,
  in_app         boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, template_code)
);
SELECT mat.enable_tenant_rls('mat.notification_pref');
