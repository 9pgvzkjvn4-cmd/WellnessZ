package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import com.medassettracker.service.UserService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.util.List;

/** The signed-in user's own account: profile, language and password (E02-05, E03-01). */
@Controller
public class AccountController {

    private final JdbcClient jdbc;
    private final UserService users;

    public AccountController(JdbcClient jdbc, UserService users) {
        this.jdbc = jdbc;
        this.users = users;
    }

    @GetMapping("/account")
    public String account(@AuthenticationPrincipal MatUser me, Model model) {
        model.addAttribute("u", jdbc.sql("""
                SELECT username, display_name, email, locale, last_login_at, password_changed_at FROM mat.app_user WHERE id = ?""")
                .param(me.getUserId()).query().singleRow());
        model.addAttribute("roles", me.getRoles());
        model.addAttribute("perms", me.getPermissions());
        return "account/index";
    }

    @PostMapping("/account")
    public String save(@RequestParam String displayName, @RequestParam(required = false) String email, @RequestParam String locale,
                       @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        if (displayName.isBlank() || !List.of("en", "ar").contains(locale)) {
            throw new BusinessRuleException("Display name and a supported language are required.");
        }
        jdbc.sql("UPDATE mat.app_user SET display_name = ?, email = ?, locale = ? WHERE id = ?")
                .params(displayName.trim(), AssetController.blank(email), locale, me.getUserId()).update();
        ra.addFlashAttribute("message", "Profile saved.");
        return "redirect:/account?lang=" + locale;
    }

    @GetMapping("/account/password")
    public String passwordForm(@AuthenticationPrincipal MatUser me, Model model) {
        model.addAttribute("forced", me.isMustChangePassword());
        return "account/password";
    }

    @PostMapping("/account/password")
    public String password(@RequestParam String current, @RequestParam String password, @RequestParam String confirm,
                           @AuthenticationPrincipal MatUser me, HttpServletRequest request, HttpServletResponse response, RedirectAttributes ra) {
        try {
            users.changeOwnPassword(me.getUserId(), me.getShortName(), current, password, confirm);
        } catch (BusinessRuleException e) {
            ra.addFlashAttribute("error", e.getMessage());
            return "redirect:/account/password";
        }
        new SecurityContextLogoutHandler().logout(request, response, SecurityContextHolder.getContext().getAuthentication());
        return "redirect:/login?changed";
    }
}
