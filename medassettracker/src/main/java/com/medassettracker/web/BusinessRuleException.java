package com.medassettracker.web;

/** A business rule the user broke; shown as a flash message on the previous page. */
public class BusinessRuleException extends RuntimeException {
    public BusinessRuleException(String message) {
        super(message);
    }
}
