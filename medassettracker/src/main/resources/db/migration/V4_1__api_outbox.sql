-- =============================================================================
-- V4_1  Stage S4 - REST API keys (SHA-256), outbox and webhooks (E19-03, E19-04, E16-04)
-- =============================================================================

CREATE TABLE mat.api_key (
  id            bigserial PRIMARY KEY,
  tenant_id     bigint NOT NULL REFERENCES mat.tenant(id),
  name          text NOT NULL,
  key_prefix    text NOT NULL UNIQUE,            -- first 12 chars, used for lookup
  key_hash      text NOT NULL,                   -- SHA-256 hex of the full key
  permissions   text[] NOT NULL DEFAULT '{API_READ}',
  created_by    bigint,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz,
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
SELECT mat.enable_tenant_rls('mat.api_key');
SELECT mat.enable_row_audit('mat.api_key');

-- Key lookup happens before a tenant context exists
CREATE FUNCTION mat.api_key_lookup(p_prefix text)
  RETURNS TABLE (key_id bigint, tenant_id bigint, tenant_code text, key_hash text, permissions text[],
                 active boolean)
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE v_prev text;
BEGIN
  v_prev := mat._push_platform();
  RETURN QUERY
    SELECT k.id, k.tenant_id, t.code, k.key_hash, k.permissions,
           (k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now()) AND t.status IN ('LIVE', 'CONFIGURING'))
      FROM mat.api_key k JOIN mat.tenant t ON t.id = k.tenant_id
     WHERE k.key_prefix = p_prefix;
  UPDATE mat.api_key SET last_used_at = now() WHERE key_prefix = p_prefix
     AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute');
  PERFORM mat._pop_platform(v_prev);
END $$;

CREATE TABLE mat.webhook_subscription (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  name         text NOT NULL,
  url          text NOT NULL CHECK (url ~ '^https?://'),
  secret       text NOT NULL,                     -- HMAC-SHA256 signing secret (encrypted at rest by pg_tde)
  event_types  text[] NOT NULL DEFAULT '{*}',
  active       boolean NOT NULL DEFAULT true,
  created_by   bigint,
  created_at   timestamptz NOT NULL DEFAULT now()
);
SELECT mat.enable_tenant_rls('mat.webhook_subscription');
SELECT mat.enable_row_audit('mat.webhook_subscription');

CREATE TABLE mat.outbox_event (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  event_type   text NOT NULL,                     -- asset.created, workorder.closed, po.created ...
  entity       text NOT NULL,
  entity_id    bigint NOT NULL,
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  dispatched   boolean NOT NULL DEFAULT false
);
CREATE INDEX outbox_pending_ix ON mat.outbox_event (dispatched, id) WHERE NOT dispatched;
SELECT mat.enable_tenant_rls('mat.outbox_event');

CREATE TABLE mat.webhook_delivery (
  id               bigserial PRIMARY KEY,
  tenant_id        bigint NOT NULL REFERENCES mat.tenant(id),
  subscription_id  bigint NOT NULL REFERENCES mat.webhook_subscription(id) ON DELETE CASCADE,
  outbox_event_id  bigint NOT NULL REFERENCES mat.outbox_event(id),
  status           text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED', 'DEAD')),
  attempts         integer NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  response_code    integer,
  last_error       text,
  delivered_at     timestamptz,
  UNIQUE (subscription_id, outbox_event_id)
);
CREATE INDEX webhook_delivery_due_ix ON mat.webhook_delivery (status, next_attempt_at) WHERE status = 'PENDING';
SELECT mat.enable_tenant_rls('mat.webhook_delivery');
