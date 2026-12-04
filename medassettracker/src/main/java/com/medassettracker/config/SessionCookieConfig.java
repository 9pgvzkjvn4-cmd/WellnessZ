package com.medassettracker.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.ServletContextInitializer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Session cookie hardening that also applies when the WAR runs in an external Tomcat
 * (where {@code server.servlet.*} properties are ignored): HttpOnly, SameSite=Lax, Secure in preprod.
 */
@Configuration
public class SessionCookieConfig {

    @Bean
    ServletContextInitializer sessionCookieInitializer(@Value("${server.servlet.session.cookie.secure:false}") boolean secure) {
        return ctx -> {
            jakarta.servlet.SessionCookieConfig c = ctx.getSessionCookieConfig();
            c.setHttpOnly(true);
            c.setSecure(secure);
            c.setAttribute("SameSite", "Lax");
            ctx.setSessionTrackingModes(java.util.EnumSet.of(jakarta.servlet.SessionTrackingMode.COOKIE));
        };
    }
}
