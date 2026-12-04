package com.medassettracker.web;

import com.medassettracker.config.MatProperties;
import com.medassettracker.security.MatUser;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;
import org.springframework.web.servlet.support.RequestContextUtils;

import java.util.Locale;

/** Values every page needs (current user, tenant, text direction) and friendly handling of database rule violations. */
@ControllerAdvice(basePackages = "com.medassettracker.web")
public class GlobalModel {

    private static final Logger log = LoggerFactory.getLogger(GlobalModel.class);
    private final JdbcClient jdbc;
    private final MatProperties props;

    public GlobalModel(JdbcClient jdbc, MatProperties props) {
        this.jdbc = jdbc;
        this.props = props;
    }

    @ModelAttribute("me")
    public MatUser me() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getPrincipal() instanceof MatUser u ? u : null;
    }

    @ModelAttribute("rtl")
    public boolean rtl(HttpServletRequest request) {
        Locale l = RequestContextUtils.getLocale(request);
        return "ar".equals(l.getLanguage());
    }

    @ModelAttribute("envName")
    public String envName() {
        return props.environment();
    }

    @ModelAttribute("unread")
    public Long unread() {
        MatUser u = me();
        if (u == null || u.isPlatform()) {
            return 0L;
        }
        return jdbc.sql("SELECT count(*) FROM mat.notification WHERE user_id = ? AND channel = 'IN_APP' AND status <> 'READ'")
                .param(u.getUserId()).query(Long.class).single();
    }

    /**
     * Database rules (separation of duties, immutability, transitions) surface as constraint or check errors.
     * Show the rule's message and return to the previous page instead of an error screen.
     */
    @ExceptionHandler({DataIntegrityViolationException.class, BusinessRuleException.class})
    public String integrity(Exception ex, HttpServletRequest request, RedirectAttributes ra) {
        String msg = DbErrors.friendly(ex);
        log.info("Rule violation on {}: {}", request.getRequestURI(), msg);
        ra.addFlashAttribute("error", msg);
        return "redirect:" + Pages.back(request);
    }

    @ExceptionHandler(DataAccessException.class)
    public String dataAccess(DataAccessException ex, HttpServletRequest request, RedirectAttributes ra) {
        String msg = DbErrors.friendly(ex);
        if (msg.startsWith("permission denied") || msg.contains("row-level security")) {
            log.warn("Database denied {} for {}: {}", request.getRequestURI(), me(), msg);
            ra.addFlashAttribute("error", "The database refused this action: " + msg);
            return "redirect:" + Pages.back(request);
        }
        if (ex.getMostSpecificCause() instanceof java.sql.SQLException p && p.getSQLState() != null
                && p.getSQLState().startsWith("P0")) {
            ra.addFlashAttribute("error", msg);
            return "redirect:" + Pages.back(request);
        }
        throw ex;
    }
}
