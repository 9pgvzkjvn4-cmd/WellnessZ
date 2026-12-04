package com.medassettracker;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.servlet.support.SpringBootServletInitializer;
import org.springframework.scheduling.annotation.EnableScheduling;

/** WAR entry point for Tomcat 10.1; {@code main} runs the embedded container for local development. */
@SpringBootApplication
@EnableScheduling
public class MedAssetTrackerApplication extends SpringBootServletInitializer {

    @Override
    protected SpringApplicationBuilder configure(SpringApplicationBuilder builder) {
        return builder.sources(MedAssetTrackerApplication.class);
    }

    public static void main(String[] args) {
        SpringApplication.run(MedAssetTrackerApplication.class, args);
    }
}
