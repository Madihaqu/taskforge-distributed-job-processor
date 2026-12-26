package com.taskforge.dto;

import com.taskforge.entity.JobPriority;
import com.taskforge.entity.JobType;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.Map;

public record CreateJobRequest(
        @NotBlank @Size(min = 2, max = 120) String name,
        @Size(max = 500) String description,
        @NotNull JobType jobType,
        @NotNull JobPriority priority,
        @Min(0) @Max(10) Integer maxRetries,
        @Min(500) @Max(30_000) Integer backoffBaseMs,
        Instant scheduledAt,
        @Size(max = 128) String idempotencyKey,
        Map<String, Object> payload
) {}
