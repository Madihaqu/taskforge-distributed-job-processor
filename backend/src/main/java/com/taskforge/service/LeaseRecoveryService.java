package com.taskforge.service;

import com.taskforge.entity.*;
import com.taskforge.repository.JobAttemptRepository;
import com.taskforge.repository.JobExecutionLogRepository;
import com.taskforge.repository.JobRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

/**
 * Periodically detects RUNNING jobs whose execution lease expired (e.g. worker crash/OOM)
 * and safely returns them to PENDING (or moves them to the Dead Letter Queue if exhausted).
 */
@Service
public class LeaseRecoveryService {
    private final JobRepository jobRepository;
    private final JobAttemptRepository attemptRepository;
    private final JobExecutionLogRepository logRepository;
    private final RetryPolicy retryPolicy;

    public LeaseRecoveryService(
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

    @Transactional
    public int recoverExpiredLeases() {
        Instant now = Instant.now();
        List<Job> expiredJobs = jobRepository.findExpiredLeaseJobsForUpdate(now);
        int recovered = 0;

        for (Job job : expiredJobs) {
            String previousOwner = job.getLeaseOwner() == null ? "unknown-worker" : job.getLeaseOwner();
            boolean canRetry = retryPolicy.shouldRetry(job.getAttemptCount(), job.getMaxRetries());

            job.setLeaseOwner(null);
            job.setLeaseExpiresAt(null);
            job.setNextRetryAt(null);
            job.setLastError("Worker lease expired (" + previousOwner + " missed heartbeats).");
            job.setUpdatedAt(now);

            if (canRetry) {
                job.setStatus(JobStatus.PENDING);
                job.setScheduledAt(now);
                job.setInDeadLetterQueue(false);
            } else {
                job.setStatus(JobStatus.FAILED);
                job.setCompletedAt(now);
                job.setInDeadLetterQueue(true);
            }
            jobRepository.save(job);

            List<JobAttempt> runningAttempts = attemptRepository.findByJobIdAndStatus(job.getId(), AttemptStatus.RUNNING);
            for (JobAttempt attempt : runningAttempts) {
                attempt.setStatus(AttemptStatus.LEASE_EXPIRED);
                attempt.setErrorMessage("Lease expired while held by " + previousOwner);
                attempt.setCompletedAt(now);
                attempt.setDurationMs((int) Math.max(0L, Duration.between(attempt.getStartedAt(), now).toMillis()));
                attemptRepository.save(attempt);
            }

            JobExecutionLog log = new JobExecutionLog();
            log.setJob(job);
            log.setWorkerId(previousOwner);
            log.setLevel(LogLevel.WARN);
            log.setMessage(canRetry
                    ? "Lease expired on " + previousOwner + "; job recovered and returned to PENDING queue."
                    : "Lease expired on " + previousOwner + "; retry budget exhausted, moved to DLQ.");
            logRepository.save(log);

            recovered++;
        }
        return recovered;
    }
}
