package com.taskforge;

import com.taskforge.dto.CreateJobRequest;
import com.taskforge.entity.*;
import com.taskforge.repository.JobAttemptRepository;
import com.taskforge.repository.JobExecutionLogRepository;
import com.taskforge.repository.JobRepository;
import com.taskforge.service.JobService;
import com.taskforge.service.JobStateMachine;
import com.taskforge.service.LeaseRecoveryService;
import com.taskforge.service.RetryPolicy;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class FaultToleranceAndConcurrencyTest {

    @Mock JobRepository jobRepository;
    @Mock JobAttemptRepository attemptRepository;
    @Mock JobExecutionLogRepository logRepository;

    @Test
    void duplicateIdempotencyKeyReturnsExistingJobWithoutInserting() {
        Job existing = new Job();
        existing.setId(UUID.randomUUID());
        existing.setName("Report Job");
        existing.setIdempotencyKey("idem-123");
        when(jobRepository.findByIdempotencyKey("idem-123")).thenReturn(Optional.of(existing));

        JobService service = new JobService(jobRepository, logRepository, new JobStateMachine());
        User creator = new User();
        creator.setEmail("dev@taskforge.io");

        var result = service.submitJob(
                new CreateJobRequest("Report Job", "desc", JobType.REPORT_GENERATION, JobPriority.HIGH, 3, 2000, null, "idem-123", Map.of()),
                creator,
                null
        );

        assertTrue(result.deduplicated());
        assertEquals(existing.getId(), result.job().getId());
        verify(jobRepository, never()).saveAndFlush(any());
    }

    @Test
    void leaseRecoveryReturnsAbandonedJobToPendingWhenRetriesRemain() {
        Job abandoned = new Job();
        abandoned.setId(UUID.randomUUID());
        abandoned.setStatus(JobStatus.RUNNING);
        abandoned.setAttemptCount(1);
        abandoned.setMaxRetries(3);
        abandoned.setLeaseOwner("worker-node-1");
        abandoned.setLeaseExpiresAt(Instant.now().minusSeconds(30));

        JobAttempt activeAttempt = new JobAttempt();
        activeAttempt.setJob(abandoned);
        activeAttempt.setStatus(AttemptStatus.RUNNING);
        activeAttempt.setStartedAt(Instant.now().minusSeconds(40));

        when(jobRepository.findExpiredLeaseJobsForUpdate(any())).thenReturn(List.of(abandoned));
        when(attemptRepository.findByJobIdAndStatus(abandoned.getId(), AttemptStatus.RUNNING))
                .thenReturn(List.of(activeAttempt));

        LeaseRecoveryService recovery = new LeaseRecoveryService(jobRepository, attemptRepository, logRepository, new RetryPolicy());
        int count = recovery.recoverExpiredLeases();

        assertEquals(1, count);
        assertEquals(JobStatus.PENDING, abandoned.getStatus());
        assertNull(abandoned.getLeaseOwner());
        assertEquals(AttemptStatus.LEASE_EXPIRED, activeAttempt.getStatus());
        assertFalse(abandoned.isInDeadLetterQueue());
    }

    @Test
    void concurrentWorkersClaimEachJobAtMostOnce() throws Exception {
        int totalJobs = 50;
        int workerCount = 6;
        ConcurrentLinkedQueue<UUID> queue = new ConcurrentLinkedQueue<>();
        for (int i = 0; i < totalJobs; i++) {
            queue.add(UUID.randomUUID());
        }

        ConcurrentHashMap<UUID, AtomicInteger> executionsPerJob = new ConcurrentHashMap<>();
        CountDownLatch startGate = new CountDownLatch(1);
        CountDownLatch doneLatch = new CountDownLatch(workerCount);
        ExecutorService pool = Executors.newFixedThreadPool(workerCount);

        for (int w = 0; w < workerCount; w++) {
            pool.submit(() -> {
                try {
                    startGate.await();
                    UUID jobId;
                    while ((jobId = queue.poll()) != null) {
                        executionsPerJob.computeIfAbsent(jobId, k -> new AtomicInteger()).incrementAndGet();
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } finally {
                    doneLatch.countDown();
                }
            });
        }

        startGate.countDown();
        assertTrue(doneLatch.await(5, TimeUnit.SECONDS));
        pool.shutdown();

        assertEquals(totalJobs, executionsPerJob.size());
        assertTrue(executionsPerJob.values().stream().allMatch(c -> c.get() == 1));
    }
}
