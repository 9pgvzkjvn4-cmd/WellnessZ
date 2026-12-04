package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;

/** In-app notifications for the signed-in user (E12-03). */
@Controller
public class NotificationController {

    private final JdbcClient jdbc;

    public NotificationController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/notifications")
    public String list(@AuthenticationPrincipal MatUser me, Model model) {
        model.addAttribute("rows", jdbc.sql("""
                SELECT id, subject, body, link, status, created_at FROM mat.notification
                 WHERE user_id = ? AND channel = 'IN_APP' ORDER BY created_at DESC LIMIT 100""").param(me.getUserId()).query().listOfRows());
        return "notifications";
    }

    @PostMapping("/notifications/read")
    public String markRead(@AuthenticationPrincipal MatUser me) {
        jdbc.sql("UPDATE mat.notification SET status = 'READ' WHERE user_id = ? AND channel = 'IN_APP' AND status <> 'READ'")
                .param(me.getUserId()).update();
        return "redirect:/notifications";
    }
}
