package com.taskforge.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "workers")
public class Worker {
    @Id
    @Column(length = 120)
    private String id;

    @Column(nullable = false)
    private String hostname;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 24)
    private WorkerState state = WorkerState.IDLE;

    @Column(name = "concurrency_slot", nullable = false)
    private int concurrencySlot = 1;

    @Column(name = "active_job_id")
    private UUID activeJobId;

    @Column(name = "jobs_processed", nullable = false)
    private int jobsProcessed = 0;

    @Column(name = "jobs_failed", nullable = false)
    private int jobsFailed = 0;

    @Column(name = "last_heartbeat_at", nullable = false)
    private Instant lastHeartbeatAt = Instant.now();

    @Column(name = "started_at", nullable = false)
    private Instant startedAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getHostname() { return hostname; }
    public void setHostname(String hostname) { this.hostname = hostname; }
    public WorkerState getState() { return state; }
    public void setState(WorkerState state) { this.state = state; }
    public int getConcurrencySlot() { return concurrencySlot; }
    public void setConcurrencySlot(int concurrencySlot) { this.concurrencySlot = concurrencySlot; }
    public UUID getActiveJobId() { return activeJobId; }
    public void setActiveJobId(UUID activeJobId) { this.activeJobId = activeJobId; }
    public int getJobsProcessed() { return jobsProcessed; }
    public void setJobsProcessed(int jobsProcessed) { this.jobsProcessed = jobsProcessed; }
    public int getJobsFailed() { return jobsFailed; }
    public void setJobsFailed(int jobsFailed) { this.jobsFailed = jobsFailed; }
    public Instant getLastHeartbeatAt() { return lastHeartbeatAt; }
    public void setLastHeartbeatAt(Instant lastHeartbeatAt) { this.lastHeartbeatAt = lastHeartbeatAt; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
