package com.taskforge.worker;

import com.taskforge.entity.JobType;
import com.taskforge.entity.Worker;
import com.taskforge.entity.WorkerState;
import com.taskforge.repository.WorkerRepository;
import com.taskforge.service.JobClaimService;
import com.taskforge.service.LeaseRecoveryService;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.net.InetAddress;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

@Component
@ConditionalOnProperty(name = "taskforge.worker.enabled", havingValue = "true", matchIfMissing = false)
public class WorkerEngine {
    private static final Logger log = LoggerFactory.getLogger(WorkerEngine.class);

    private final JobClaimService claimService;
    private final LeaseRecoveryService leaseRecoveryService;
    private final WorkerRepository workerRepository;
    private final Map<JobType, TaskHandler> handlers = new EnumMap<>(JobType.class);
    private final ExecutorService executor;
    private final int poolSize;
    private final Duration leaseDuration;
    private final String hostname;

    public WorkerEngine(
            JobClaimService claimService,
            LeaseRecoveryService leaseRecoveryService,
            WorkerRepository workerRepository,
            List<TaskHandler> handlerList,
            @Value("${taskforge.worker.pool-size:3}") int poolSize,
            @Value("${taskforge.worker.lease-duration-ms:10000}") long leaseDurationMs
    ) {
        this.claimService = claimService;
        this.leaseRecoveryService = leaseRecoveryService;
        this.workerRepository = workerRepository;
        this.poolSize = poolSize;
        this.leaseDuration = Duration.ofMillis(leaseDurationMs);
        this.executor = Executors.newFixedThreadPool(poolSize);
        this.hostname = resolveHostname();
        for (TaskHandler h : handlerList) {
            this.handlers.put(h.supports(), h);
        }
    }

    @Scheduled(fixedDelayString = "${taskforge.worker.poll-interval-ms:1000}")
    public void dispatchWorkers() {
        for (int i = 1; i <= poolSize; i++) {
            final int slot = i;
            final String workerId = "worker-node-" + slot;
            executor.submit(() -> runWorkerCycle(workerId, slot));
        }
    }

    @Scheduled(fixedDelayString = "${taskforge.worker.recovery-interval-ms:4000}")
    public void sweepExpiredLeases() {
        int recovered = leaseRecoveryService.recoverExpiredLeases();
        if (recovered > 0) {
            log.warn("Recovered {} abandoned job(s) whose worker lease expired.", recovered);
        }
    }

    private void runWorkerCycle(String workerId, int slot) {
        updateHeartbeat(workerId, slot, WorkerState.IDLE, null);
        var claimedOpt = claimService.claimNext(workerId, leaseDuration);
        if (claimedOpt.isEmpty()) {
            return;
        }
        var claimed = claimedOpt.get();
        var job = claimed.job();
        long startNs = System.nanoTime();
        updateHeartbeat(workerId, slot, WorkerState.BUSY, job.getId());

        try {
            TaskHandler handler = handlers.get(job.getJobType());
            if (handler == null) {
                throw new IllegalStateException("No handler registered for " + job.getJobType());
            }
            Map<String, Object> result = handler.execute(job, claimed.attemptNumber());
            int durationMs = (int) Math.max(1L, (System.nanoTime() - startNs) / 1_000_000L);
            claimService.completeSuccess(job.getId(), claimed.attemptId(), workerId, result, durationMs);
            recordWorkerCounter(workerId, true);
        } catch (Exception ex) {
            int durationMs = (int) Math.max(1L, (System.nanoTime() - startNs) / 1_000_000L);
            claimService.completeFailure(job.getId(), claimed.attemptId(), workerId, ex.getMessage(), durationMs);
            recordWorkerCounter(workerId, false);
        } finally {
            updateHeartbeat(workerId, slot, WorkerState.IDLE, null);
        }
    }

    private void updateHeartbeat(String workerId, int slot, WorkerState state, java.util.UUID activeJobId) {
        Instant now = Instant.now();
        Worker worker = workerRepository.findById(workerId).orElseGet(() -> {
            Worker w = new Worker();
            w.setId(workerId);
            w.setHostname(hostname);
            w.setConcurrencySlot(slot);
            return w;
        });
        worker.setState(state);
        worker.setActiveJobId(activeJobId);
        worker.setLastHeartbeatAt(now);
        worker.setUpdatedAt(now);
        workerRepository.save(worker);
    }

    private void recordWorkerCounter(String workerId, boolean succeeded) {
        workerRepository.findById(workerId).ifPresent(w -> {
            if (succeeded) {
                w.setJobsProcessed(w.getJobsProcessed() + 1);
            } else {
                w.setJobsFailed(w.getJobsFailed() + 1);
            }
            w.setUpdatedAt(Instant.now());
            workerRepository.save(w);
        });
    }

    private String resolveHostname() {
        try {
            return InetAddress.getLocalHost().getHostName();
        } catch (Exception ignored) {
            return "taskforge-node";
        }
    }

    @PreDestroy
    public void shutdown() {
        executor.shutdown();
        try {
            if (!executor.awaitTermination(10, TimeUnit.SECONDS)) {
                executor.shutdownNow();
            }
        } catch (InterruptedException e) {
            executor.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }
}
