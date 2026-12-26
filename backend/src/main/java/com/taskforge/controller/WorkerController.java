package com.taskforge.controller;

import com.taskforge.entity.AttemptStatus;
import com.taskforge.entity.JobStatus;
import com.taskforge.entity.WorkerState;
import com.taskforge.repository.JobAttemptRepository;
import com.taskforge.repository.JobExecutionLogRepository;
import com.taskforge.repository.JobRepository;
import com.taskforge.repository.WorkerRepository;
import com.taskforge.service.LeaseRecoveryService;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class WorkerController {
    private final WorkerRepository workerRepository;
    private final JobRepository jobRepository;
    private final JobAttemptRepository attemptRepository;
    private final JobExecutionLogRepository logRepository;
    private final LeaseRecoveryService leaseRecoveryService;

    public WorkerController(
            WorkerRepository workerRepository,
            JobRepository jobRepository,
            JobAttemptRepository attemptRepository,
            JobExecutionLogRepository logRepository,
            LeaseRecoveryService leaseRecoveryService
    ) {
        this.workerRepository = workerRepository;
        this.jobRepository = jobRepository;
        this.attemptRepository = attemptRepository;
        this.logRepository = logRepository;
        this.leaseRecoveryService = leaseRecoveryService;
    }

    @GetMapping("/workers")
    public Map<String, Object> listWorkers() {
        return Map.of("workers", workerRepository.findAllByOrderByIdAsc());
    }

    @PostMapping("/workers/recover-leases")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> recoverLeases() {
        return Map.of("recoveredCount", leaseRecoveryService.recoverExpiredLeases());
    }

    @GetMapping("/history")
    public Map<String, Object> history(@RequestParam(defaultValue = "100") int limit) {
        int safeLimit = Math.min(250, Math.max(1, limit));
        return Map.of("logs", logRepository.findAllByOrderByCreatedAtDesc(PageRequest.of(0, safeLimit)));
    }

    @GetMapping("/metrics")
    public Map<String, Object> metrics() {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("totalJobs", jobRepository.count());
        payload.put("pendingJobs", jobRepository.countByStatus(JobStatus.PENDING));
        payload.put("scheduledJobs", jobRepository.countByStatus(JobStatus.SCHEDULED));
        payload.put("runningJobs", jobRepository.countByStatus(JobStatus.RUNNING));
        payload.put("retryingJobs", jobRepository.countByStatus(JobStatus.RETRYING));
        payload.put("succeededJobs", jobRepository.countByStatus(JobStatus.SUCCEEDED));
        payload.put("failedJobs", jobRepository.countByStatus(JobStatus.FAILED));
        payload.put("cancelledJobs", jobRepository.countByStatus(JobStatus.CANCELLED));
        payload.put("dlqCount", jobRepository.countByInDeadLetterQueueTrue());
        payload.put("activeWorkers", workerRepository.countByStateIn(List.of(WorkerState.IDLE, WorkerState.BUSY)));
        payload.put("leaseRecoveryCount", attemptRepository.countByStatus(AttemptStatus.LEASE_EXPIRED));
        return payload;
    }
}
