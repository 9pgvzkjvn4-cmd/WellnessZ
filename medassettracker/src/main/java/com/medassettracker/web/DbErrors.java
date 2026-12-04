package com.medassettracker.web;

import org.springframework.core.NestedExceptionUtils;

import java.util.Map;

/** Turns database rule violations into messages a user can act on. */
public final class DbErrors {

    private static final Map<String, String> CONSTRAINTS = Map.ofEntries(
            Map.entry("wo_sod_performer_not_signer", "Separation of duties: the person who performed the work cannot sign it off."),
            Map.entry("wo_closed_is_signed", "A work order can only be closed once it is signed off."),
            Map.entry("approval_sod_requester_not_approver", "Separation of duties: the requester cannot approve their own request."),
            Map.entry("disposal_sod_requester_not_approver", "Separation of duties: the person who requested the disposal cannot approve it."),
            Map.entry("custody_sod_requester_not_approver", "Separation of duties: the requester cannot approve their own transfer."),
            Map.entry("recall_action_sod_performer_not_verifier", "Separation of duties: the person who performed a recall action cannot verify it."),
            Map.entry("recall_closure_needs_evidence", "A recall can only be closed with closure evidence."),
            Map.entry("disposal_evidence_required", "Disposal evidence is required (environmental certificate, plus data-wipe certificate for data-bearing devices)."),
            Map.entry("replacement_links_asset", "A replacement request must name the asset being replaced."),
            Map.entry("dismiss_needs_reason", "A dismissed recall match needs a reason."),
            Map.entry("work_order_open_schedule_uk", "This schedule already has an open work order."),
            Map.entry("tenant_registration_uk", "A facility with this registration number already exists."),
            Map.entry("asset_tenant_id_asset_tag_key", "An asset with this tag already exists."));

    private DbErrors() {
    }

    public static String friendly(Throwable ex) {
        Throwable root = NestedExceptionUtils.getMostSpecificCause(ex);
        String msg = root.getMessage() == null ? ex.toString() : root.getMessage();
        for (Map.Entry<String, String> e : CONSTRAINTS.entrySet()) {
            if (msg.contains(e.getKey())) {
                return e.getValue();
            }
        }
        // PostgreSQL: "ERROR: <text>\n  Detail/Where: ..." - keep the first line without the prefix
        String first = msg.lines().findFirst().orElse(msg).replaceFirst("^ERROR:\\s*", "");
        return first.length() > 300 ? first.substring(0, 300) : first;
    }
}
