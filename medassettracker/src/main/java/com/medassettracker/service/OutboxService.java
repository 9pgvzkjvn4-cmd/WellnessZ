package com.medassettracker.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.util.Map;

/** Transactional outbox (E19-04): events are written in the same transaction as the change and delivered later by OutboxDispatcher. */
@Service
public class OutboxService {

    private final JdbcClient jdbc;
    private final ObjectMapper json;

    public OutboxService(JdbcClient jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public void publish(String eventType, String entity, long entityId, Map<String, ?> payload) {
        try {
            jdbc.sql("""
                    INSERT INTO mat.outbox_event(tenant_id, event_type, entity, entity_id, payload)
                    VALUES (mat.current_tenant(), ?, ?, ?, CAST(? AS jsonb))""")
                    .params(eventType, entity, entityId, json.writeValueAsString(payload)).update();
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
