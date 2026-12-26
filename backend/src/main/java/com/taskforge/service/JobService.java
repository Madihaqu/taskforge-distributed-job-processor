package com.taskforge.service;

import com.taskforge.dto.CreateJobRequest;
import com.taskforge.entity.*;
import com.taskforge.exception.ResourceNotFoundException;
import com.taskforge.repository.JobExecutionLogRepository;
import com.taskforge.repository.JobRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
public class JobService {
    private final JobRepository jobRepository;
    private final JobExecutionLogRepository logRepository;
    private final JobStateMachine stateMachine;

    public JobService(
            JobRepository jobRepository,
            JobExecutionLogRepository logRepository,
            JobStateMachine stateMachine
    ) {
        this.jobRepository = jobRepository;
        this.logRepository = logRepository;
        this.stateMachine = stateMachine;
    }

    public record SubmissionResult(Job job, boolean deduplicated) {}

    @Transactional
    public SubmissionResult submitJob(CreateJobRequest request, User creator, String headerIdempotencyKey) {
        String key = request.idempotencyKey() != null && !request.idempotencyKey().isBlank()
                ? request.idempotencyKey().trim()
                : (headerIdempotencyKey != null && !headerIdempotencyKey.isBlank() ? headerIdempotencyKey.trim() : null);

        if (key != null) {
            Optional<Job> existing = jobRepository.findByIdempotencyKey(key);
            if (existing.isPresent()) {
                return new SubmissionResult(existing.get(), true);
            }
        }

        Instant now = Instant.now();
        Instant scheduledAt = request.scheduledAt() != null && request.scheduledAt().isAfter(now)
                ? request.scheduledAt()
                : now;

        Job job = new Job();
        job.setName(request.name().trim());
        job.setDescription(request.description() == null ? "" : request.description().trim());
        job.setJobType(request.jobType());
        job.setPriority(request.priority());
        job.setStatus(scheduledAt.isAfter(now) ? JobStatus.SCHEDULED : JobStatus.PENDING);
        job.setPayload(request.payload() == null ? Map.of() : request.payload());
        job.setIdempotencyKey(key);
        job.setMaxRetries(request.maxRetries() == null ? 3 : request.maxRetries());
        job.setBackoffBaseMs(request.backoffBaseMs() == null ? 2000 : request.backoffBaseMs());
        job.setScheduledAt(scheduledAt);
        job.setCreatedBy(creator);
        job.setCreatedAt(now);
        job.setUpdatedAt(now);

        try {
            Job saved = jobRepository.saveAndFlush(job);
            appendLog(saved, null, null, LogLevel.INFO,
                    "Job enqueued as " + saved.getStatus() + " (" + saved.getPriority() + " priority)");
            return new SubmissionResult(saved, false);
        } catch (DataIntegrityViolationException ex) {
            // Concurrent race on unique idempotency_key: fetch the winning record.
            if (key != null) {
                Optional<Job> winner = jobRepository.findByIdempotencyKey(key);
                if (winner.isPresent()) {
                    return new SubmissionResult(winner.get(), true);
                }
            }
            throw ex;
        }
    }

    @Transactional
    public Job cancelJob(UUID jobId, String actorEmail) {
        Job job = jobRepository.findById(jobId)
                .orElseThrow(() -> new ResourceNotFoundException("Job not found: " + jobId));
        JobStatus previous = job.getStatus();
        stateMachine.validateTransition(previous, JobStatus.CANCELLED);

        job.setStatus(JobStatus.CANCELLED);
        job.setLeaseOwner(null);
        job.setLeaseExpiresAt(null);
        job.setNextRetryAt(null);
        job.setCompletedAt(Instant.now());
        job.setUpdatedAt(Instant.now());
        Job saved = jobRepository.save(job);
        appendLog(saved, null, null, LogLevel.WARN,
                "Job cancelled by " + actorEmail + " (previous state: " + previous + ")");
        return saved;
    }

    @Transactional
    public Job requeueJob(UUID jobId, String actorEmail) {
        Job job = jobRepository.findById(jobId)
                .orElseThrow(() -> new ResourceNotFoundException("Job not found: " + jobId));
        JobStatus previous = job.getStatus();
        stateMachine.validateTransition(previous, JobStatus.PENDING);

        Instant now = Instant.now();
        job.setStatus(JobStatus.PENDING);
        job.setInDeadLetterQueue(false);
        job.setScheduledAt(now);
        job.setNextRetryAt(null);
        job.setLeaseOwner(null);
        job.setLeaseExpiresAt(null);
        job.setCompletedAt(null);
        job.setAttemptCount(0);
        job.setLastError(null);
        job.setUpdatedAt(now);
        Job saved = jobRepository.save(job);
        appendLog(saved, null, null, LogLevel.INFO,
                "Job manually requeued from " + previous + " to PENDING by " + actorEmail);
        return saved;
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
