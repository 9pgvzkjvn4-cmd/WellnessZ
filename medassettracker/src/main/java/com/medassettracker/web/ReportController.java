package com.medassettracker.web;

import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Network dashboards (E18-01), risk heatmap, replacement planning (E18-02) and exports. Data is scoped by RLS. */
@Controller
public class ReportController {

    private static final String REPLACEMENT_SQL = """
            SELECT asset_id, asset_tag, site_code, device_type_name, status, purchase_date, purchase_cost, currency_code,
                   expected_life_years, age_years, risk_score, corrective_24m, parts_cost_24m, labour_minutes_24m,
                   round(40 * least(age_years / nullif(expected_life_years, 0), 1.5) / 1.5
                         + 30 * coalesce(risk_score, 0) / 22.0
                         + 20 * least(corrective_24m / 6.0, 1)
                         + 10 * least(parts_cost_24m / nullif(purchase_cost, 0), 1), 1) AS priority_score
              FROM mat.rpt_replacement_input
             ORDER BY priority_score DESC NULLS LAST, age_years DESC""";

    private final JdbcClient jdbc;

    public ReportController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/reports")
    @PreAuthorize("hasAuthority('PERM_DASHBOARD_VIEW')")
    public String reports(Model model) {
        model.addAttribute("compliance", jdbc.sql("SELECT * FROM mat.rpt_site_compliance WHERE assets > 0 ORDER BY site_code").query().listOfRows());
        List<Map<String, Object>> heat = jdbc.sql("""
                SELECT h.site_code, h.capability_code, h.assets, h.overdue_work, h.avg_risk FROM mat.rpt_heatmap h ORDER BY h.site_code""")
                .query().listOfRows();
        Set<String> caps = new LinkedHashSet<>();
        Map<String, Map<String, Map<String, Object>>> grid = new LinkedHashMap<>();
        for (Map<String, Object> h : heat) {
            caps.add((String) h.get("capability_code"));
            grid.computeIfAbsent((String) h.get("site_code"), k -> new LinkedHashMap<>()).put((String) h.get("capability_code"), h);
        }
        List<String> capList = new ArrayList<>(caps);
        capList.sort(String::compareTo);
        model.addAttribute("heatCaps", capList);
        model.addAttribute("heatGrid", grid);
        model.addAttribute("replacement", jdbc.sql(REPLACEMENT_SQL + " LIMIT 25").query().listOfRows());
        return "reports/index";
    }

    @GetMapping("/reports/assets.xlsx")
    @PreAuthorize("hasAuthority('PERM_REPORT_EXPORT')")
    public ResponseEntity<byte[]> assetsXlsx(@RequestParam(required = false) Long site, @RequestParam(required = false) String status) throws IOException {
        List<Map<String, Object>> rows = jdbc.sql("""
                SELECT asset_tag, status, device_type_code, device_type_name, capability_code, manufacturer, model, serial_no, udi_di,
                       site_code, site_name, country_code, purchase_date, purchase_cost, currency_code, warranty_expiry, risk_score,
                       expected_life_years
                  FROM mat.rpt_asset_register
                 WHERE (CAST(:site AS bigint) IS NULL OR site_id = :site) AND (CAST(:status AS text) IS NULL OR status = :status)
                 ORDER BY asset_tag""").param("site", site).param("status", AssetController.blank(status)).query().listOfRows();
        return xlsx("asset-register", "Assets", rows);
    }

    @GetMapping("/reports/replacement.xlsx")
    @PreAuthorize("hasAuthority('PERM_REPORT_EXPORT')")
    public ResponseEntity<byte[]> replacementXlsx() throws IOException {
        return xlsx("replacement-plan", "Replacement plan", jdbc.sql(REPLACEMENT_SQL).query().listOfRows());
    }

    @GetMapping("/reports/compliance.csv")
    @PreAuthorize("hasAuthority('PERM_REPORT_EXPORT')")
    public ResponseEntity<byte[]> complianceCsv() {
        List<Map<String, Object>> rows = jdbc.sql("""
                SELECT site_code, site_name, country_code, site_type, assets, in_service, availability_pct, planned_closed_12m, pm_on_time_pct,
                       overdue_work, open_work, open_recall_matches, avg_risk FROM mat.rpt_site_compliance ORDER BY site_code""").query().listOfRows();
        return download("site-compliance-" + LocalDate.now() + ".csv", "text/csv", Csv.write(rows).getBytes(StandardCharsets.UTF_8));
    }

    static ResponseEntity<byte[]> xlsx(String name, String sheetName, List<Map<String, Object>> rows) throws IOException {
        try (SXSSFWorkbook wb = new SXSSFWorkbook(200); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet(sheetName);
            CellStyle bold = wb.createCellStyle();
            Font f = wb.createFont();
            f.setBold(true);
            bold.setFont(f);
            if (!rows.isEmpty()) {
                Row header = sheet.createRow(0);
                int c = 0;
                for (String k : rows.get(0).keySet()) {
                    var cell = header.createCell(c++);
                    cell.setCellValue(k);
                    cell.setCellStyle(bold);
                }
                int r = 1;
                for (Map<String, Object> row : rows) {
                    Row x = sheet.createRow(r++);
                    c = 0;
                    for (Object v : row.values()) {
                        var cell = x.createCell(c++);
                        if (v instanceof Number n) {
                            cell.setCellValue(n instanceof BigDecimal b ? b.doubleValue() : n.doubleValue());
                        } else if (v != null) {
                            cell.setCellValue(Csv.safe(v.toString()));
                        }
                    }
                }
            }
            wb.write(out);
            return download(name + "-" + LocalDate.now() + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", out.toByteArray());
        }
    }

    static ResponseEntity<byte[]> download(String filename, String type, byte[] body) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(filename).build().toString())
                .contentType(MediaType.parseMediaType(type)).body(body);
    }
}
