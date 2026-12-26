package com.taskforge;

import com.taskforge.entity.Job;
import com.taskforge.entity.JobPriority;
import com.taskforge.service.RetryPolicy;
import com.taskforge.worker.PriorityJobComparator;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.PriorityQueue;

import static org.junit.jupiter.api.Assertions.*;

class PriorityAndRetryTest {

    @Test
    void priorityComparatorOrdersHighThenNormalThenLowWithFifoTieBreak() {
        Instant base = Instant.parse("2026-01-01T10:00:00Z");

        Job low = makeJob("low", JobPriority.LOW, base, base);
        Job normalOlder = makeJob("normal-older", JobPriority.NORMAL, base, base);
        Job normalNewer = makeJob("normal-newer", JobPriority.NORMAL, base, base.plusSeconds(10));
        Job high = makeJob("high", JobPriority.HIGH, base.plusSeconds(5), base.plusSeconds(5));

        PriorityQueue<Job> pq = new PriorityQueue<>(new PriorityJobComparator());
        pq.addAll(List.of(low, normalNewer, high, normalOlder));

        Job first = pq.poll();
        Job second = pq.poll();
        Job third = pq.poll();
        Job fourth = pq.poll();

        assertNotNull(first);
        assertNotNull(second);
        assertNotNull(third);
        assertNotNull(fourth);
        assertEquals("high", first.getName());
        assertEquals("normal-older", second.getName());
        assertEquals("normal-newer", third.getName());
        assertEquals("low", fourth.getName());
    }

    @Test
    void retryPolicyAppliesExponentialBackoffWithCapAndEnforcesMaxRetries() {
        RetryPolicy policy = new RetryPolicy();
        assertTrue(policy.shouldRetry(1, 3));
        assertTrue(policy.shouldRetry(3, 3));
        assertFalse(policy.shouldRetry(4, 3));

        assertEquals(Duration.ofMillis(1000), policy.computeBackoff(1, 1000, false));
        assertEquals(Duration.ofMillis(2000), policy.computeBackoff(2, 1000, false));
        assertEquals(Duration.ofMillis(4000), policy.computeBackoff(3, 1000, false));
        assertEquals(Duration.ofMillis(60_000), policy.computeBackoff(10, 1000, false));
    }

    private Job makeJob(String name, JobPriority priority, Instant scheduledAt, Instant createdAt) {
        Job j = new Job();
        j.setName(name);
        j.setPriority(priority);
        j.setScheduledAt(scheduledAt);
        j.setCreatedAt(createdAt);
        return j;
    }
}
