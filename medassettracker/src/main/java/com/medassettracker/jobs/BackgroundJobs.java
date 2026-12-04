package com.medassettracker.jobs;

import com.medassettracker.config.MatProperties;
import com.medassettracker.db.ActorContext;
import com.medassettracker.db.DbContext;
import com.medassettracker.service.ScheduleService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

/**
 * Scheduled background work (single application instance; see the deployment guide for clustering):
 * <ul>
 *   <li>outbox: fan out domain events to webhook subscriptions and deliver them with HMAC-SHA256 signatures and retry</li>
 *   <li>nightly: open planned-maintenance work orders that fall due within the horizon, per LIVE tenant</li>
 *   <li>reminders: licence, document, contract and calibration expiry at 60 / 30 / 7 days</li>
 *   <li>mail: send pending e-mail notifications through SMTP (Mailpit in development)</li>
 * </ul>
 */
@Component
public class BackgroundJobs {

    private static final Logger LOG = LoggerFactory.getLogger(BackgroundJobs.class);
    private static final DbContext SYSTEM = DbContext.platform(null, "system:jobs");
    private static final int MAX_WEBHOOK_ATTEMPTS = 8;
    private static final int MAX_MAIL_ATTEMPTS = 5;

    private final JdbcClient jdbc;
    private final ScheduleService schedules;
    private final MatProperties props;
    private final JavaMailSender mail;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();

    public BackgroundJobs(JdbcClient jdbc, ScheduleService schedules, MatProperties props, JavaMailSender mail) {
        this.jdbc = jdbc;
        this.schedules = schedules;
        this.props = props;
        this.mail = mail;
    }

    // ------------------------------------------------------------------ outbox / webhooks

    @Scheduled(fixedDelayString = "${mat.jobs.outbox-delay-ms:15000}", initialDelay = 20000)
    public void outbox() {
        if (!props.jobs().enabled()) {
            return;
        }
        ActorContext.runAs(SYSTEM, () -> {
            jdbc.sql("""
                    WITH ev AS (SELECT id, tenant_id, event_type FROM mat.outbox_event WHERE NOT dispatched ORDER BY id LIMIT 500),
                         ins AS (INSERT INTO mat.webhook_delivery(tenant_id, subscription_id, outbox_event_id)
                                 SELECT ev.tenant_id, s.id, ev.id FROM ev JOIN mat.webhook_subscription s
                                   ON s.tenant_id = ev.tenant_id AND s.active AND (ev.event_type = ANY (s.event_types) OR '*' = ANY (s.event_types))
                                 ON CONFLICT DO NOTHING RETURNING 1)
                    UPDATE mat.outbox_event o SET dispatched = true FROM ev WHERE o.id = ev.id""").update();
            List<Map<String, Object>> due = jdbc.sql("""
                    SELECT d.id, d.attempts, s.url, s.secret, e.id AS event_id, e.event_type, e.entity, e.entity_id, e.payload::text AS payload,
                           e.created_at, t.code AS tenant_code
                      FROM mat.webhook_delivery d JOIN mat.webhook_subscription s ON s.id = d.subscription_id
                      JOIN mat.outbox_event e ON e.id = d.outbox_event_id JOIN mat.tenant t ON t.id = d.tenant_id
                     WHERE d.status = 'PENDING' AND d.next_attempt_at <= now() AND s.active ORDER BY d.id LIMIT 50""").query().listOfRows();
            for (Map<String, Object> d : due) {
                deliver(d);
            }
        });
    }

    private void deliver(Map<String, Object> d) {
        long id = ((Number) d.get("id")).longValue();
        int attempts = ((Number) d.get("attempts")).intValue() + 1;
        String body = "{\"id\":" + d.get("event_id") + ",\"type\":\"" + d.get("event_type") + "\",\"tenant\":\"" + d.get("tenant_code")
                + "\",\"entity\":\"" + d.get("entity") + "\",\"entityId\":" + d.get("entity_id") + ",\"occurredAt\":\"" + d.get("created_at")
                + "\",\"data\":" + d.get("payload") + "}";
        Integer code = null;
        String error = null;
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create((String) d.get("url"))).timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json")
                    .header("X-MAT-Event", (String) d.get("event_type"))
                    .header("X-MAT-Delivery", String.valueOf(id))
                    .header("X-MAT-Signature", "sha256=" + hmac((String) d.get("secret"), body))
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            HttpResponse<Void> resp = http.send(req, HttpResponse.BodyHandlers.discarding());
            code = resp.statusCode();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            error = "interrupted";
        } catch (Exception e) {
            error = e.getClass().getSimpleName() + ": " + e.getMessage();
        }
        if (code != null && code >= 200 && code < 300) {
            jdbc.sql("UPDATE mat.webhook_delivery SET status = 'DELIVERED', attempts = ?, response_code = ?, delivered_at = now(), last_error = NULL WHERE id = ?")
                    .params(attempts, code, id).update();
        } else {
            String status = attempts >= MAX_WEBHOOK_ATTEMPTS ? "DEAD" : "PENDING";
            jdbc.sql("""
                    UPDATE mat.webhook_delivery SET status = ?, attempts = ?, response_code = ?, last_error = ?,
                           next_attempt_at = now() + make_interval(mins => ?) WHERE id = ?""")
                    .params(status, attempts, code, error == null ? "HTTP " + code : left(error, 500), 1 << Math.min(attempts, 10), id).update();
        }
    }

    static String hmac(String secret, String body) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
    }

    // ------------------------------------------------------------------ nightly planned maintenance

    @Scheduled(cron = "${mat.jobs.schedule-cron:0 15 2 * * *}")
    public void nightlySchedules() {
        if (!props.jobs().enabled()) {
            return;
        }
        List<Map<String, Object>> tenants = ActorContext.callAs(SYSTEM,
                () -> jdbc.sql("SELECT id, code FROM mat.tenant WHERE status = 'LIVE' ORDER BY id").query().listOfRows());
        for (Map<String, Object> t : tenants) {
            long tenantId = ((Number) t.get("id")).longValue();
            try {
                int n = ActorContext.callAs(DbContext.tenantSystem(tenantId, "system:scheduler"),
                        () -> schedules.generateDueWorkOrders(props.jobs().scheduleHorizonDays(), null));
                LOG.info("Planned maintenance: {} work orders opened for tenant {}", n, t.get("code"));
            } catch (RuntimeException e) {
                LOG.error("Planned maintenance generation failed for tenant {}", t.get("code"), e);
            }
        }
    }

    // ------------------------------------------------------------------ reminders

    @Scheduled(cron = "${mat.jobs.reminder-cron:0 0 6 * * *}")
    public void reminders() {
        if (!props.jobs().enabled()) {
            return;
        }
        ActorContext.runAs(SYSTEM, () -> {
            jdbc.sql("""
                    INSERT INTO mat.reminder(tenant_id, kind, ref_entity, ref_id, title, due_date)
                    SELECT te.tenant_id, 'TEST_EQUIPMENT_CALIBRATION', 'TEST_EQUIPMENT', te.id, 'Calibration due: ' || te.name || ' ' || te.serial_no, te.calibration_due
                      FROM mat.test_equipment te WHERE te.active
                    ON CONFLICT (tenant_id, kind, ref_entity, ref_id) DO UPDATE SET due_date = EXCLUDED.due_date,
                           last_sent_days = CASE WHEN mat.reminder.due_date <> EXCLUDED.due_date THEN NULL ELSE mat.reminder.last_sent_days END,
                           status = CASE WHEN mat.reminder.due_date <> EXCLUDED.due_date THEN 'OPEN' ELSE mat.reminder.status END""").update();
            List<Map<String, Object>> due = jdbc.sql("""
                    SELECT r.id, r.tenant_id, r.kind, r.title, r.due_date, r.ref_entity, r.ref_id, d.threshold
                      FROM mat.reminder r
                      CROSS JOIN LATERAL (SELECT min(x) AS threshold FROM unnest(r.remind_days) x WHERE r.due_date - current_date <= x) d
                     WHERE r.status = 'OPEN' AND d.threshold IS NOT NULL AND (r.last_sent_days IS NULL OR d.threshold < r.last_sent_days)""")
                    .query().listOfRows();
            for (Map<String, Object> r : due) {
                String roles = "TEST_EQUIPMENT_CALIBRATION".equals(r.get("kind")) || "CONTRACT_EXPIRY".equals(r.get("kind"))
                        ? "{FACILITY_ADMIN,BIOMED_HEAD}" : "{FACILITY_ADMIN,QUALITY_SAFETY_OFFICER}";
                String subject = r.get("title") + " - due " + r.get("due_date");
                String link = "TENANT".equals(r.get("ref_entity")) ? "/setup?step=1" : "/documents?view=expiring";
                for (String channel : List.of("IN_APP", "EMAIL")) {
                    jdbc.sql("""
                            INSERT INTO mat.notification(tenant_id, user_id, channel, template_code, locale, subject, body, link)
                            SELECT DISTINCT u.tenant_id, u.id, ?, ?, u.locale, ?, ?, ?
                              FROM mat.app_user u JOIN mat.user_role ur ON ur.user_id = u.id
                             WHERE u.tenant_id = ? AND u.status = 'ACTIVE' AND ur.role_code = ANY (CAST(? AS text[]))
                               AND (? = 'IN_APP' OR u.email IS NOT NULL)""")
                            .params(channel, r.get("kind"), subject, subject + ". Reminder sent " + r.get("threshold") + " days ahead.", link,
                                    r.get("tenant_id"), roles, channel).update();
                }
                jdbc.sql("UPDATE mat.reminder SET last_sent_days = ? WHERE id = ?").params(r.get("threshold"), r.get("id")).update();
            }
            if (!due.isEmpty()) {
                LOG.info("Reminders: {} notifications prepared", due.size());
            }
        });
    }

    // ------------------------------------------------------------------ e-mail

    @Scheduled(fixedDelayString = "${mat.jobs.mail-delay-ms:30000}", initialDelay = 30000)
    public void mail() {
        if (!props.jobs().enabled() || !props.mail().enabled()) {
            return;
        }
        ActorContext.runAs(SYSTEM, () -> {
            List<Map<String, Object>> pending = jdbc.sql("""
                    SELECT n.id, n.subject, n.body, n.link, n.attempts, u.email FROM mat.notification n JOIN mat.app_user u ON u.id = n.user_id
                     WHERE n.channel = 'EMAIL' AND n.status = 'PENDING' AND n.attempts < ? ORDER BY n.id LIMIT 50""")
                    .param(MAX_MAIL_ATTEMPTS).query().listOfRows();
            for (Map<String, Object> n : pending) {
                try {
                    SimpleMailMessage m = new SimpleMailMessage();
                    m.setFrom(props.mail().from());
                    m.setTo((String) n.get("email"));
                    m.setSubject("[MedAssetTracker] " + n.get("subject"));
                    m.setText(n.get("body") + (n.get("link") == null ? "" : "\n\n" + props.mail().baseUrl() + n.get("link")));
                    mail.send(m);
                    jdbc.sql("UPDATE mat.notification SET status = 'SENT', sent_at = now(), attempts = attempts + 1 WHERE id = ?").param(n.get("id")).update();
                } catch (RuntimeException e) {
                    int attempts = ((Number) n.get("attempts")).intValue() + 1;
                    jdbc.sql("UPDATE mat.notification SET attempts = ?, error = ?, status = ? WHERE id = ?")
                            .params(attempts, left(String.valueOf(e.getMessage()), 500), attempts >= MAX_MAIL_ATTEMPTS ? "FAILED" : "PENDING", n.get("id"))
                            .update();
                }
            }
        });
    }

    private static String left(String s, int n) {
        return s.length() <= n ? s : s.substring(0, n);
    }
}
