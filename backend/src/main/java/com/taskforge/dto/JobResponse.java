package com.taskforge.dto;

import com.taskforge.entity.Job;
import com.taskforge.entity.JobPriority;
import com.taskforge.entity.JobStatus;
import com.taskforge.entity.JobType;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

public record JobResponse(
        UUID id,
        String name,
        String description,
        JobType jobType,
        JobPriority priority,
        JobStatus status,
        Map<String, Object> payload,
        Map<String, Object> result,
        String idempotencyKey,
        int maxRetries,
        int attemptCount,
        int backoffBaseMs,
        Instant scheduledAt,
        Instant nextRetryAt,
        Instant startedAt,
        Instant completedAt,
        Integer executionDurationMs,
        String leaseOwner,
        Instant leaseExpiresAt,
        String lastError,
        boolean inDeadLetterQueue,
        String createdByEmail,
        Instant createdAt,
        Instant updatedAt
) {
    public static JobResponse from(Job job) {
        return new JobResponse(
                job.getId(),
                job.getName(),
                job.getDescription(),
                job.getJobType(),
                job.getPriority(),
                job.getStatus(),
                job.getPayload(),
                job.getResult(),
                job.getIdempotencyKey(),
                job.getMaxRetries(),
                job.getAttemptCount(),
                job.getBackoffBaseMs(),
                job.getScheduledAt(),
                job.getNextRetryAt(),
                job.getStartedAt(),
                job.getCompletedAt(),
                job.getExecutionDurationMs(),
                job.getLeaseOwner(),
                job.getLeaseExpiresAt(),
                job.getLastError(),
                job.isInDeadLetterQueue(),
                job.getCreatedBy() != null ? job.getCreatedBy().getEmail() : null,
                job.getCreatedAt(),
                job.getUpdatedAt()
        );
    }
}
