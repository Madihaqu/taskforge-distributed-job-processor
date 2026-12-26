package com.taskforge.service;

import com.taskforge.entity.*;
import com.taskforge.repository.JobAttemptRepository;
import com.taskforge.repository.JobExecutionLogRepository;
import com.taskforge.repository.JobRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
public class JobClaimService {
    private final JobRepository jobRepository;
    private final JobAttemptRepository attemptRepository;
    private final JobExecutionLogRepository logRepository;
    private final RetryPolicy retryPolicy;

    public JobClaimService(
            JobRepository jobRepository,
            JobAttemptRepository attemptRepository,
            JobExecutionLogRepository logRepository,
            RetryPolicy retryPolicy
    ) {
        this.jobRepository = jobRepository;
        this.attemptRepository = attemptRepository;
        this.logRepository = logRepository;
        this.retryPolicy = retryPolicy;
    }

    public record ClaimedJob(Job job, UUID attemptId, int attemptNumber) {}

    @Transactional
    public Optional<ClaimedJob> claimNext(String workerId, Duration leaseDuration) {
        Instant now = Instant.now();
        Instant leaseExpiry = now.plus(leaseDuration);
        Optional<Job> claimedOpt = jobRepository.claimNextEligibleJob(workerId, now, leaseExpiry);
        if (claimedOpt.isEmpty()) {
            return Optional.empty();
        }
        Job job = claimedOpt.get();
        JobAttempt attempt = new JobAttempt();
        attempt.setJob(job);
        attempt.setAttemptNumber(job.getAttemptCount());
        attempt.setWorkerId(workerId);
        attempt.setStatus(AttemptStatus.RUNNING);
        attempt.setStartedAt(now);
        JobAttempt savedAttempt = attemptRepository.save(attempt);

        appendLog(job, savedAttempt.getId(), workerId, LogLevel.INFO,
                "Claimed atomically via SKIP LOCKED (attempt #" + job.getAttemptCount() + ")");
        return Optional.of(new ClaimedJob(job, savedAttempt.getId(), job.getAttemptCount()));
    }

    @Transactional
    public void completeSuccess(UUID jobId, UUID attemptId, String workerId, Map<String, Object> result, int durationMs) {
        Job job = jobRepository.findById(jobId).orElse(null);
        // Fencing guard: ignore late writes if lease ownership changed.
        if (job == null || job.getStatus() != JobStatus.RUNNING || !workerId.equals(job.getLeaseOwner())) {
            return;
        }
        Instant now = Instant.now();
        job.setStatus(JobStatus.SUCCEEDED);
        job.setResult(result);
        job.setCompletedAt(now);
        job.setExecutionDurationMs(durationMs);
        job.setLeaseOwner(null);
        job.setLeaseExpiresAt(null);
        job.setNextRetryAt(null);
        job.setLastError(null);
        job.setInDeadLetterQueue(false);
        job.setUpdatedAt(now);
        jobRepository.save(job);

        attemptRepository.findById(attemptId).ifPresent(a -> {
            a.setStatus(AttemptStatus.SUCCEEDED);
            a.setOutputSummary(result);
            a.setCompletedAt(now);
            a.setDurationMs(durationMs);
            attemptRepository.save(a);
        });
        appendLog(job, attemptId, workerId, LogLevel.INFO, "Job SUCCEEDED in " + durationMs + "ms");
    }

    @Transactional
    public void completeFailure(UUID jobId, UUID attemptId, String workerId, String errorMessage, int durationMs) {
        Job job = jobRepository.findById(jobId).orElse(null);
        if (job == null || job.getStatus() != JobStatus.RUNNING || !workerId.equals(job.getLeaseOwner())) {
            return;
        }
        Instant now = Instant.now();
        boolean canRetry = retryPolicy.shouldRetry(job.getAttemptCount(), job.getMaxRetries());
        Duration backoff = canRetry ? retryPolicy.computeBackoff(job.getAttemptCount(), job.getBackoffBaseMs(), true) : null;

        job.setLeaseOwner(null);
        job.setLeaseExpiresAt(null);
        job.setLastError(errorMessage);
        job.setExecutionDurationMs(durationMs);
        job.setUpdatedAt(now);
        if (canRetry) {
            job.setStatus(JobStatus.RETRYING);
            job.setNextRetryAt(now.plus(backoff));
        } else {
            job.setStatus(JobStatus.FAILED);
            job.setCompletedAt(now);
            job.setInDeadLetterQueue(true);
        }
        jobRepository.save(job);

        attemptRepository.findById(attemptId).ifPresent(a -> {
            a.setStatus(AttemptStatus.FAILED);
            a.setErrorMessage(errorMessage);
            a.setCompletedAt(now);
            a.setDurationMs(durationMs);
            attemptRepository.save(a);
        });
        appendLog(job, attemptId, workerId, canRetry ? LogLevel.WARN : LogLevel.ERROR,
                canRetry
                        ? "Attempt #" + job.getAttemptCount() + " failed; retry scheduled in " + backoff.toMillis() + "ms"
                        : "Retry budget exhausted. Moved to Dead Letter Queue: " + errorMessage);
    }

    private void appendLog(Job job, UUID attemptId, String workerId, LogLevel level, String message) {
        JobExecutionLog log = new JobExecutionLog();
        log.setJob(job);
        log.setAttemptId(attemptId);
        log.setWorkerId(workerId);
        log.setLevel(level);
        log.setMessage(message);
        logRepository.save(log);
    }
}
