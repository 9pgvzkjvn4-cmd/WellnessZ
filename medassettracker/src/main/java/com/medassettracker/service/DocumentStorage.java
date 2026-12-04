package com.medassettracker.service;

import com.medassettracker.config.MatProperties;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.HexFormat;
import java.util.UUID;

/**
 * File storage for documents (E12-01). The FS backend writes to {@code mat.storage.fs-root}/tenant/yyyy/MM/uuid;
 * object keys never contain user input. An S3 backend can implement the same three methods (see deployment guide).
 */
@Service
public class DocumentStorage {

    public record Stored(String objectKey, long size, String sha256) {
    }

    private final Path root;

    public DocumentStorage(MatProperties props) {
        if (!"FS".equalsIgnoreCase(props.storage().backend())) {
            throw new IllegalStateException("Only the FS storage backend is included in this build (mat.storage.backend=FS)");
        }
        this.root = Path.of(props.storage().fsRoot()).toAbsolutePath().normalize();
    }

    public Stored store(long tenantId, InputStream in) throws IOException {
        LocalDate d = LocalDate.now();
        String key = tenantId + "/" + d.getYear() + "/" + String.format("%02d", d.getMonthValue()) + "/" + UUID.randomUUID();
        Path target = resolve(key);
        Files.createDirectories(target.getParent());
        MessageDigest md;
        try {
            md = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        try (DigestInputStream din = new DigestInputStream(in, md)) {
            Files.copy(din, target, StandardCopyOption.REPLACE_EXISTING);
        }
        return new Stored(key, Files.size(target), HexFormat.of().formatHex(md.digest()));
    }

    public Path resolve(String objectKey) {
        Path p = root.resolve(objectKey).normalize();
        if (!p.startsWith(root)) {
            throw new IllegalArgumentException("invalid object key");
        }
        return p;
    }

    public Path root() {
        return root;
    }
}
