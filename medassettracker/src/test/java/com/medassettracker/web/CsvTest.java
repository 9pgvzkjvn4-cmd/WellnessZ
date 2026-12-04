package com.medassettracker.web;

import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class CsvTest {

    @Test
    void neutralisesSpreadsheetFormulas() {
        assertThat(Csv.safe("=HYPERLINK(\"http://x\")")).startsWith("'=");
        assertThat(Csv.safe("+1+1")).isEqualTo("'+1+1");
        assertThat(Csv.safe("@SUM(A1)")).isEqualTo("'@SUM(A1)");
        assertThat(Csv.safe("-12.5")).isEqualTo("-12.5");
        assertThat(Csv.safe("Infusion pump")).isEqualTo("Infusion pump");
    }

    @Test
    void roundTripsQuotesCommasAndNewlines() {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("tag", "GEMS-000001");
        row.put("note", "said \"hello\", then\nleft");
        row.put("empty", null);
        String csv = Csv.write(List.of(row));
        List<List<String>> back = Csv.read(csv);
        assertThat(back).hasSize(2);
        assertThat(back.get(0)).containsExactly("tag", "note", "empty");
        assertThat(back.get(1)).containsExactly("GEMS-000001", "said \"hello\", then\nleft", "");
    }

    @Test
    void readsSemicolonsAndUtf8Bom() {
        List<List<String>> rows = Csv.read("﻿device_type;site_code\r\nمضخة تسريب;G001\r\n");
        assertThat(rows).containsExactly(List.of("device_type", "site_code"), List.of("مضخة تسريب", "G001"));
    }
}
