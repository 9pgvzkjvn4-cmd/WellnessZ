package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import com.medassettracker.service.DocumentStorage;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.LocalDate;
import java.util.Map;
import java.util.Set;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/** Documents with versions and expiry reminders (E12). Files are always served as attachments. */
@Controller
public class DocumentController {

    private static final Set<String> ALLOWED = Set.of("pdf", "png", "jpg", "jpeg", "docx", "xlsx", "csv", "txt");
    private final JdbcClient jdbc;
    private final DocumentStorage storage;

    public DocumentController(JdbcClient jdbc, DocumentStorage storage) {
        this.jdbc = jdbc;
        this.storage = storage;
    }

    @GetMapping("/documents")
    @PreAuthorize("hasAuthority('PERM_DOC_VIEW')")
    public String list(@RequestParam(defaultValue = "expiring") String view, Model model) {
        model.addAttribute("view", view);
        model.addAttribute("rows", jdbc.sql("""
                SELECT d.id, d.title, d.document_type_code, t.name AS type_name, d.entity, d.entity_id, d.expiry_date, d.current_version,
                       d.created_at, (d.expiry_date < current_date) AS expired, (d.expiry_date - current_date) AS days_left,
                       (SELECT count(*) FROM mat.document_version v WHERE v.document_id = d.id) AS versions
                  FROM mat.document d JOIN mat.document_type t ON t.code = d.document_type_code
                 WHERE d.status = 'ACTIVE' AND (:view = 'all' OR (d.expiry_date IS NOT NULL AND d.expiry_date <= current_date + 90))
                 ORDER BY CASE WHEN :view = 'all' THEN NULL ELSE d.expiry_date END, d.created_at DESC LIMIT 300""")
                .param("view", view).query().listOfRows());
        return "documents/list";
    }

    @GetMapping("/documents/upload")
    @PreAuthorize("hasAuthority('PERM_DOC_MANAGE')")
    public String uploadForm(@RequestParam(defaultValue = "TENANT") String entity, @RequestParam(required = false) Long entityId,
                             @RequestParam(required = false) Long documentId, @AuthenticationPrincipal MatUser me, Model model) {
        model.addAttribute("entity", entity);
        model.addAttribute("entityId", entityId != null ? entityId : "TENANT".equals(entity) ? me.getTenantId() : null);
        model.addAttribute("documentId", documentId);
        model.addAttribute("types", jdbc.sql("SELECT code, name, has_expiry FROM mat.document_type ORDER BY sort_order").query().listOfRows());
        return "documents/upload";
    }

    @PostMapping("/documents")
    @PreAuthorize("hasAuthority('PERM_DOC_MANAGE')")
    @Transactional
    public String upload(@RequestParam String entity, @RequestParam long entityId, @RequestParam(required = false) Long documentId,
                         @RequestParam(required = false) String typeCode, @RequestParam(required = false) String title,
                         @RequestParam(required = false) LocalDate expiryDate, @RequestParam("file") MultipartFile file,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) throws IOException {
        if (file.isEmpty()) {
            throw new BusinessRuleException("Choose a file to upload.");
        }
        String name = file.getOriginalFilename() == null ? "file" : file.getOriginalFilename().replaceAll("[\\\\/\\r\\n\"]", "_");
        String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase() : "";
        if (!ALLOWED.contains(ext)) {
            throw new BusinessRuleException("File type not allowed. Allowed: " + String.join(", ", ALLOWED));
        }
        long docId;
        int version;
        if (documentId == null) {
            if (typeCode == null || title == null || title.isBlank()) {
                throw new BusinessRuleException("Document type and title are required.");
            }
            docId = jdbc.sql("""
                    INSERT INTO mat.document(tenant_id, document_type_code, title, entity, entity_id, expiry_date, current_version, created_by)
                    VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, 1, ?) RETURNING id""")
                    .params(typeCode, title.trim(), entity, entityId, expiryDate, me.getUserId()).query(Long.class).single();
            version = 1;
        } else {
            docId = documentId;
            version = jdbc.sql("UPDATE mat.document SET current_version = current_version + 1, expiry_date = coalesce(?, expiry_date) WHERE id = ? RETURNING current_version")
                    .params(expiryDate, documentId).query(Integer.class).optional().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        }
        DocumentStorage.Stored stored = storage.store(me.getTenantId(), file.getInputStream());
        jdbc.sql("""
                INSERT INTO mat.document_version(tenant_id, document_id, version, storage_backend, object_key, filename, content_type, size_bytes,
                                                 sha256, scan_status, uploaded_by)
                VALUES (mat.current_tenant(), ?, ?, 'FS', ?, ?, ?, ?, ?, 'NOT_SCANNED', ?)""")
                .params(docId, version, stored.objectKey(), name, contentType(ext), stored.size(), stored.sha256(), me.getUserId()).update();
        if (expiryDate != null) {
            jdbc.sql("""
                    INSERT INTO mat.reminder(tenant_id, kind, ref_entity, ref_id, title, due_date)
                    VALUES (mat.current_tenant(), 'DOCUMENT_EXPIRY', 'DOCUMENT', ?, ?, ?)""")
                    .params(docId, title == null ? name : title, expiryDate).update();
        }
        ra.addFlashAttribute("message", "Document uploaded (version " + version + ", SHA-256 " + stored.sha256().substring(0, 12) + "...).");
        return "redirect:" + switch (entity) {
            case "ASSET" -> "/assets/" + entityId + "?tab=DOCUMENTS";
            case "DISPOSAL" -> "/disposals/" + entityId;
            case "RECALL" -> "/recalls/" + entityId;
            case "WORK_ORDER" -> "/workorders/" + entityId;
            default -> "/documents?view=all";
        };
    }

    @GetMapping("/documents/{id}/download")
    @PreAuthorize("hasAuthority('PERM_DOC_VIEW') or hasAuthority('PERM_ASSET_VIEW')")
    public ResponseEntity<Resource> download(@PathVariable long id) {
        Map<String, Object> v = jdbc.sql("""
                SELECT v.object_key, v.filename, v.content_type FROM mat.document_version v JOIN mat.document d ON d.id = v.document_id
                 WHERE d.id = ? AND v.version = d.current_version""").param(id).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "No file stored for this document (demo metadata only)"));
        var path = storage.resolve((String) v.get("object_key"));
        if (!Files.exists(path)) {
            throw new ResponseStatusException(NOT_FOUND);
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename((String) v.get("filename"), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType((String) v.get("content_type")))
                .body(new FileSystemResource(path));
    }

    private static String contentType(String ext) {
        return switch (ext) {
            case "pdf" -> "application/pdf";
            case "png" -> "image/png";
            case "jpg", "jpeg" -> "image/jpeg";
            case "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            case "csv" -> "text/csv";
            default -> "text/plain";
        };
    }
}
