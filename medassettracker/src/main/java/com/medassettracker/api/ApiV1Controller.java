package com.medassettracker.api;

import com.medassettracker.security.ApiKeyAuthFilter.ApiClient;
import com.medassettracker.service.OutboxService;
import com.medassettracker.web.BusinessRuleException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeIn;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Integration API (E19-01/02): read access to the register and work orders, fault intake. Authenticated with a tenant API key
 * (header X-API-Key); every query runs in that tenant's row-level-security context.
 */
@RestController
@RequestMapping("/api/v1")
@Tag(name = "MedAssetTracker API v1")
@SecurityScheme(name = "apiKey", type = SecuritySchemeType.APIKEY, in = SecuritySchemeIn.HEADER, paramName = "X-API-Key")
@SecurityRequirement(name = "apiKey")
public class ApiV1Controller {

    private static final int MAX_LIMIT = 500;
    private final JdbcClient jdbc;
    private final OutboxService outbox;

    public ApiV1Controller(JdbcClient jdbc, OutboxService outbox) {
        this.jdbc = jdbc;
        this.outbox = outbox;
    }

    private static final String ASSET_SQL = """
            SELECT a.id, a.asset_tag, a.status, a.device_type_code, dt.name AS device_type, dt.capability_code, a.manufacturer, a.model,
                   a.serial_no, a.udi_di, s.code AS site_code, r.code AS room_code, a.purchase_date, a.purchase_cost, a.currency_code,
                   a.warranty_expiry, coalesce(a.risk_score, dt.risk_score) AS risk_score, a.qr_token, a.version, a.updated_at
              FROM mat.asset a JOIN mat.device_type dt ON dt.code = a.device_type_code JOIN mat.site s ON s.id = a.site_id
              LEFT JOIN mat.room r ON r.id = a.room_id""";

    @GetMapping("/sites")
    @PreAuthorize("hasAuthority('PERM_API_READ')")
    @Operation(summary = "Sites of the tenant")
    public List<Map<String, Object>> sites() {
        return jdbc.sql("SELECT id, code, name, site_type, country_code, time_zone, currency_code, active FROM mat.site ORDER BY code")
                .query().listOfRows();
    }

    @GetMapping("/assets")
    @PreAuthorize("hasAuthority('PERM_API_READ')")
    @Operation(summary = "Asset register, optionally filtered; keyset paging with afterId")
    public Map<String, Object> assets(@RequestParam(required = false) String site, @RequestParam(required = false) String status,
                                      @RequestParam(required = false) String updatedSince, @RequestParam(defaultValue = "0") long afterId,
                                      @RequestParam(defaultValue = "100") int limit) {
        int lim = Math.max(1, Math.min(MAX_LIMIT, limit));
        List<Map<String, Object>> rows = jdbc.sql(ASSET_SQL + "\n" + """
                 WHERE a.id > :after AND (CAST(:site AS text) IS NULL OR s.code = :site) AND (CAST(:status AS text) IS NULL OR a.status = :status)
                   AND (CAST(:since AS timestamptz) IS NULL OR a.updated_at >= CAST(:since AS timestamptz))
                 ORDER BY a.id LIMIT :lim""")
                .param("after", afterId).param("site", site).param("status", status).param("since", updatedSince).param("lim", lim)
                .query().listOfRows();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", rows);
        out.put("nextAfterId", rows.size() == lim ? rows.get(rows.size() - 1).get("id") : null);
        return out;
    }

    @GetMapping("/assets/{tag}")
    @PreAuthorize("hasAuthority('PERM_API_READ')")
    @Operation(summary = "One asset by asset tag, with open work orders")
    public ResponseEntity<Map<String, Object>> asset(@PathVariable String tag) {
        return jdbc.sql(ASSET_SQL + " WHERE a.asset_tag = ?").param(tag).query().listOfRows().stream().findFirst()
                .map(a -> {
                    Map<String, Object> m = new LinkedHashMap<>(a);
                    m.put("openWorkOrders", jdbc.sql("""
                            SELECT wo_number, kind, status, priority, due_date FROM mat.work_order
                             WHERE asset_id = ? AND status NOT IN ('CLOSED', 'CANCELLED') ORDER BY due_date""").param(a.get("id")).query().listOfRows());
                    return ResponseEntity.ok(m);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/work-orders")
    @PreAuthorize("hasAuthority('PERM_API_READ')")
    @Operation(summary = "Work orders; filter by status, kind or due date")
    public Map<String, Object> workOrders(@RequestParam(required = false) String status, @RequestParam(required = false) String kind,
                                          @RequestParam(required = false) LocalDate dueBefore, @RequestParam(defaultValue = "0") long afterId,
                                          @RequestParam(defaultValue = "100") int limit) {
        int lim = Math.max(1, Math.min(MAX_LIMIT, limit));
        List<Map<String, Object>> rows = jdbc.sql("""
                SELECT w.id, w.wo_number, w.kind, w.status, w.priority, w.title, a.asset_tag, s.code AS site_code, w.due_date, w.started_at,
                       w.completed_at, w.result, w.labour_minutes, w.signed_off_at, w.version
                  FROM mat.work_order w JOIN mat.asset a ON a.id = w.asset_id JOIN mat.site s ON s.id = w.site_id
                 WHERE w.id > :after AND (CAST(:status AS text) IS NULL OR w.status = :status) AND (CAST(:kind AS text) IS NULL OR w.kind = :kind)
                   AND (CAST(:due AS date) IS NULL OR w.due_date < :due)
                 ORDER BY w.id LIMIT :lim""")
                .param("after", afterId).param("status", status).param("kind", kind).param("due", dueBefore).param("lim", lim).query().listOfRows();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", rows);
        out.put("nextAfterId", rows.size() == lim ? rows.get(rows.size() - 1).get("id") : null);
        return out;
    }

    public record FaultRequest(@NotBlank String assetTag, @NotBlank @Size(max = 2000) String description, String severity,
                               boolean outOfService, String reporter) {
    }

    @PostMapping("/faults")
    @PreAuthorize("hasAuthority('PERM_API_WRITE')")
    @Transactional
    @Operation(summary = "Report a fault (e.g. from a nurse-call or helpdesk system); opens a corrective work order")
    public ResponseEntity<Map<String, Object>> fault(@Valid @RequestBody FaultRequest req, @AuthenticationPrincipal ApiClient client) {
        Map<String, Object> asset = jdbc.sql("SELECT id, site_id, status FROM mat.asset WHERE asset_tag = ?").param(req.assetTag()).query()
                .listOfRows().stream().findFirst().orElseThrow(() -> new BusinessRuleException("Unknown asset tag " + req.assetTag()));
        String severity = req.severity() == null ? "MEDIUM" : req.severity().toUpperCase();
        if (!List.of("LOW", "MEDIUM", "HIGH", "URGENT").contains(severity)) {
            throw new BusinessRuleException("severity must be LOW, MEDIUM, HIGH or URGENT");
        }
        Long reporter = jdbc.sql("""
                SELECT u.id FROM mat.app_user u JOIN mat.user_role r ON r.user_id = u.id WHERE r.role_code = 'FACILITY_ADMIN' AND u.status = 'ACTIVE'
                 ORDER BY u.id LIMIT 1""").query(Long.class).optional()
                .orElseThrow(() -> new BusinessRuleException("The tenant has no active facility administrator to own API faults."));
        String description = "[API key " + client.keyId() + (req.reporter() == null ? "" : ", reported by " + req.reporter()) + "] " + req.description();
        long faultId = jdbc.sql("""
                INSERT INTO mat.fault_report(tenant_id, asset_id, site_id, description, severity, out_of_service, status, reported_by)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, 'WO_CREATED', ?) RETURNING id""")
                .params(asset.get("id"), asset.get("site_id"), description, severity, req.outOfService(), reporter).query(Long.class).single();
        String wo = jdbc.sql("SELECT mat.next_number('WO')").query(String.class).single();
        long woId = jdbc.sql("""
                INSERT INTO mat.work_order(tenant_id, wo_number, asset_id, site_id, kind, status, priority, title, fault_report_id, due_date, created_by)
                VALUES (mat.current_tenant(), ?, ?, ?, 'CORRECTIVE', 'OPEN', ?, ?, ?, current_date + 2, ?) RETURNING id""")
                .params(wo, asset.get("id"), asset.get("site_id"), severity, "Fault: " + left(req.description(), 80), faultId, reporter)
                .query(Long.class).single();
        jdbc.sql("UPDATE mat.fault_report SET work_order_id = ? WHERE id = ?").params(woId, faultId).update();
        if (req.outOfService() && "IN_SERVICE".equals(asset.get("status"))) {
            jdbc.sql("SELECT set_config('mat.status_reason', ?, true)").param("Fault reported via API: " + left(req.description(), 100)).query().singleRow();
            jdbc.sql("UPDATE mat.asset SET status = 'UNDER_REPAIR' WHERE id = ?").param(asset.get("id")).update();
        }
        outbox.publish("fault.reported", "fault_report", faultId, Map.of("faultId", faultId, "workOrder", wo, "assetTag", req.assetTag()));
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("faultId", faultId, "workOrder", wo));
    }

    private static String left(String s, int n) {
        return s.length() <= n ? s : s.substring(0, n);
    }

    @ExceptionHandler(BusinessRuleException.class)
    public ResponseEntity<Map<String, String>> business(BusinessRuleException e) {
        return ResponseEntity.unprocessableEntity().body(Map.of("error", "rule", "message", e.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, String>> invalid(MethodArgumentNotValidException e) {
        return ResponseEntity.badRequest().body(Map.of("error", "validation", "message",
                e.getBindingResult().getFieldErrors().stream().map(f -> f.getField() + " " + f.getDefaultMessage()).reduce((a, b) -> a + "; " + b).orElse("")));
    }

    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<Map<String, String>> data(DataAccessException e) {
        return ResponseEntity.badRequest().body(Map.of("error", "data", "message", "The request violates a data rule."));
    }
}
