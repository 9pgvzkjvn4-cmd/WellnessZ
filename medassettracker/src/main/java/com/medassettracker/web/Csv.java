package com.medassettracker.web;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Minimal RFC 4180 CSV writer/reader with spreadsheet formula-injection protection. */
public final class Csv {

    private Csv() {
    }

    /** Prefix values that a spreadsheet would treat as a formula. */
    public static String safe(String v) {
        if (!v.isEmpty() && "=+-@\t\r".indexOf(v.charAt(0)) >= 0 && !v.matches("-?\\d+(\\.\\d+)?")) {
            return "'" + v;
        }
        return v;
    }

    public static String write(List<Map<String, Object>> rows) {
        StringBuilder sb = new StringBuilder();
        if (rows.isEmpty()) {
            return "";
        }
        sb.append(String.join(",", rows.get(0).keySet())).append("\r\n");
        for (Map<String, Object> row : rows) {
            boolean first = true;
            for (Object v : row.values()) {
                if (!first) {
                    sb.append(',');
                }
                first = false;
                if (v != null) {
                    String s = safe(v.toString());
                    if (s.contains(",") || s.contains("\"") || s.contains("\n") || s.contains("\r")) {
                        s = "\"" + s.replace("\"", "\"\"") + "\"";
                    }
                    sb.append(s);
                }
            }
            sb.append("\r\n");
        }
        return sb.toString();
    }

    public static List<List<String>> read(String text) {
        List<List<String>> out = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean quoted = false;
        String t = text.startsWith("﻿") ? text.substring(1) : text;
        for (int i = 0; i < t.length(); i++) {
            char ch = t.charAt(i);
            if (quoted) {
                if (ch == '"') {
                    if (i + 1 < t.length() && t.charAt(i + 1) == '"') {
                        cell.append('"');
                        i++;
                    } else {
                        quoted = false;
                    }
                } else {
                    cell.append(ch);
                }
            } else if (ch == '"') {
                quoted = true;
            } else if (ch == ',' || ch == ';') {
                row.add(cell.toString().trim());
                cell.setLength(0);
            } else if (ch == '\n' || ch == '\r') {
                if (ch == '\r' && i + 1 < t.length() && t.charAt(i + 1) == '\n') {
                    i++;
                }
                row.add(cell.toString().trim());
                cell.setLength(0);
                if (!(row.size() == 1 && row.get(0).isEmpty())) {
                    out.add(row);
                }
                row = new ArrayList<>();
            } else {
                cell.append(ch);
            }
        }
        if (cell.length() > 0 || !row.isEmpty()) {
            row.add(cell.toString().trim());
            out.add(row);
        }
        return out;
    }
}
