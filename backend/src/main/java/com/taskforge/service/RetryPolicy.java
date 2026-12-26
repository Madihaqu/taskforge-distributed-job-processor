package com.taskforge.service;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.concurrent.ThreadLocalRandom;

/**
 * Computes capped exponential backoff with bounded jitter to prevent thundering-herd retries.
 */
@Component
public class RetryPolicy {
    private static final long MAX_BACKOFF_MS = 60_000L;

    public boolean shouldRetry(int attemptCount, int maxRetries) {
        return attemptCount <= maxRetries;
    }

    public Duration computeBackoff(int attemptCount, int baseBackoffMs, boolean withJitter) {
        int exponent = Math.max(0, attemptCount - 1);
        long raw = (long) Math.min(MAX_BACKOFF_MS, baseBackoffMs * Math.pow(2, exponent));
        if (!withJitter) {
            return Duration.ofMillis(raw);
        }
        long maxJitter = Math.min(750L, Math.max(1L, raw / 4));
        long jitter = ThreadLocalRandom.current().nextLong(0L, maxJitter + 1L);
        return Duration.ofMillis(raw + jitter);
    }
}
