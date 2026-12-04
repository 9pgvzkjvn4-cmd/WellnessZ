package com.medassettracker.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** Application settings ({@code mat.*}); secrets come from environment variables, never from files in the WAR. */
@ConfigurationProperties(prefix = "mat")
public record MatProperties(
        @DefaultValue("dev") String environment,
        @DefaultValue Security security,
        @DefaultValue Storage storage,
        @DefaultValue Mail mail,
        @DefaultValue Jobs jobs) {

    public record Security(
            @DefaultValue("5") int maxFailedAttempts,
            @DefaultValue("15") int lockMinutes,
            @DefaultValue("30") int idleTimeoutMinutes,
            @DefaultValue("20") int loginRatePerMinute,
            @DefaultValue("12") int minPasswordLength,
            @DefaultValue("false") boolean hsts,
            @DefaultValue("false") boolean oidcEnabled) {
    }

    /** Document storage: FS (default, a directory on the server) or S3 (MinIO / AWS) - see DocumentStorage. */
    public record Storage(
            @DefaultValue("FS") String backend,
            @DefaultValue("./data/documents") String fsRoot,
            @DefaultValue("26214400") long maxUploadBytes) {
    }

    public record Mail(
            @DefaultValue("false") boolean enabled,
            @DefaultValue("no-reply@medassettracker.local") String from,
            @DefaultValue("http://localhost:8080/medassettracker") String baseUrl) {
    }

    public record Jobs(
            @DefaultValue("true") boolean enabled,
            @DefaultValue("30") int scheduleHorizonDays,
            @DefaultValue("60000") long outboxDelayMs) {
    }
}
