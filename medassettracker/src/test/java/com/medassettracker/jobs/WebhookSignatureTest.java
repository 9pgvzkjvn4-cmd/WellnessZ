package com.medassettracker.jobs;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class WebhookSignatureTest {

    @Test
    void hmacSha256MatchesRfc4231TestCase2() throws Exception {
        // RFC 4231 test case 2: key "Jefe", data "what do ya want for nothing?"
        assertThat(BackgroundJobs.hmac("Jefe", "what do ya want for nothing?"))
                .isEqualTo("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
    }
}
