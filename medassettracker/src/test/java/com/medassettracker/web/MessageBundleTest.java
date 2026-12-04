package com.medassettracker.web;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** Every message key used by a template exists in English and Arabic, and both bundles have the same keys. */
class MessageBundleTest {

    private static final Pattern KEY = Pattern.compile("#\\{([A-Za-z0-9_.]+)");

    private static Properties load(String name) throws IOException {
        Properties p = new Properties();
        try (var in = new InputStreamReader(MessageBundleTest.class.getResourceAsStream("/" + name), StandardCharsets.UTF_8)) {
            p.load(in);
        }
        return p;
    }

    @Test
    void templatesOnlyUseDefinedKeys() throws IOException {
        Set<String> used = new TreeSet<>();
        try (Stream<Path> files = Files.walk(Path.of("src/main/resources/templates"))) {
            for (Path f : files.filter(p -> p.toString().endsWith(".html")).toList()) {
                Matcher m = KEY.matcher(Files.readString(f));
                while (m.find()) {
                    used.add(m.group(1));
                }
            }
        }
        for (String v : new String[]{"open", "mine", "signoff", "closed", "all"}) {
            used.add("wo.view." + v);
        }
        Properties en = load("messages.properties");
        Properties ar = load("messages_ar.properties");
        assertThat(used).allSatisfy(k -> assertThat(en).as("English key " + k).containsKey(k));
        assertThat(used).allSatisfy(k -> assertThat(ar).as("Arabic key " + k).containsKey(k));
        assertThat(new TreeSet<>(ar.stringPropertyNames())).isEqualTo(new TreeSet<>(en.stringPropertyNames()));
    }
}
