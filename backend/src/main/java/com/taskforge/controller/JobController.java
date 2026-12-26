package com.taskforge.controller;

import com.taskforge.dto.CreateJobRequest;
import com.taskforge.dto.JobResponse;
import com.taskforge.entity.Job;
import com.taskforge.entity.JobStatus;
import com.taskforge.entity.User;
import com.taskforge.exception.ResourceNotFoundException;
import com.taskforge.repository.JobAttemptRepository;
import com.taskforge.repository.JobExecutionLogRepository;
import com.taskforge.repository.JobRepository;
import com.taskforge.repository.UserRepository;
import com.taskforge.service.JobService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/jobs")
public class JobController {
    private final JobService jobService;
    private final JobRepository jobRepository;
    private final JobAttemptRepository attemptRepository;
    private final JobExecutionLogRepository logRepository;
    private final UserRepository userRepository;

    public JobController(
            JobService jobService,
            JobRepository jobRepository,
            JobAttemptRepository attemptRepository,
            JobExecutionLogRepository logRepository,
            UserRepository userRepository
    ) {
        this.jobService = jobService;
        this.jobRepository = jobRepository;
        this.attemptRepository = attemptRepository;
        this.logRepository = logRepository;
        this.userRepository = userRepository;
    }

    @GetMapping
    public Page<JobResponse> listJobs(
            @RequestParam(required = false) JobStatus status,
            @RequestParam(defaultValue = "false") boolean dlqOnly,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        var pageable = PageRequest.of(Math.max(0, page), Math.min(100, Math.max(1, size)), Sort.by(Sort.Direction.DESC, "createdAt"));
        if (dlqOnly) {
            return jobRepository.findByInDeadLetterQueueTrue(pageable).map(JobResponse::from);
        }
        if (status != null) {
            return jobRepository.findByStatus(status, pageable).map(JobResponse::from);
        }
        return jobRepository.findAll(pageable).map(JobResponse::from);
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> submitJob(
            @Valid @RequestBody CreateJobRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String headerKey,
            Authentication auth
    ) {
        User creator = userRepository.findByEmail(auth.getName())
                .orElseThrow(() -> new ResourceNotFoundException("Authenticated user not found"));
        var result = jobService.submitJob(request, creator, headerKey);
        return ResponseEntity
                .status(result.deduplicated() ? HttpStatus.OK : HttpStatus.CREATED)
                .body(Map.of(
                        "job", JobResponse.from(result.job()),
                        "deduplicated", result.deduplicated()
                ));
    }

    @GetMapping("/{id}")
    public Map<String, Object> getJobDetails(@PathVariable UUID id) {
        Job job = jobRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Job not found: " + id));
        return Map.of(
                "job", JobResponse.from(job),
                "attempts", attemptRepository.findByJobIdOrderByAttemptNumberDesc(id),
                "logs", logRepository.findByJobIdOrderByCreatedAtAsc(id)
        );
    }

    @PostMapping("/{id}/cancel")
    public Map<String, Object> cancelJob(@PathVariable UUID id, Authentication auth) {
        return Map.of("job", JobResponse.from(jobService.cancelJob(id, auth.getName())));
    }

    @PostMapping("/{id}/requeue")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> requeueJob(@PathVariable UUID id, Authentication auth) {
        return Map.of("job", JobResponse.from(jobService.requeueJob(id, auth.getName())));
    }
}
