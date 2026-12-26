package com.taskforge.repository;

import com.taskforge.entity.Job;
import com.taskforge.entity.JobStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface JobRepository extends JpaRepository<Job, UUID> {

    Optional<Job> findByIdempotencyKey(String idempotencyKey);

    Page<Job> findByInDeadLetterQueueTrue(Pageable pageable);

    Page<Job> findByStatus(JobStatus status, Pageable pageable);

    long countByStatus(JobStatus status);

    long countByInDeadLetterQueueTrue();

    /**
     * Atomic job claim using PostgreSQL row-level locking (SKIP LOCKED).
     * Guarantees two concurrent workers or service instances never execute the same job.
     */
    @Query(value = """
            WITH next_job AS (
                SELECT id FROM jobs
                WHERE (status IN ('PENDING', 'SCHEDULED') AND scheduled_at <= :now)
                   OR (status = 'RETRYING' AND (next_retry_at IS NULL OR next_retry_at <= :now))
                ORDER BY priority_rank DESC, scheduled_at ASC, created_at ASC
                FOR UPDATE SKIP LOCKED
                LIMIT 1
            )
            UPDATE jobs j
            SET status = 'RUNNING',
                lease_owner = :workerId,
                lease_expires_at = :leaseExpiresAt,
                attempt_count = j.attempt_count + 1,
                started_at = COALESCE(j.started_at, :now),
                updated_at = :now
            FROM next_job
            WHERE j.id = next_job.id
            RETURNING j.*
            """, nativeQuery = true)
    Optional<Job> claimNextEligibleJob(
            @Param("workerId") String workerId,
            @Param("now") Instant now,
            @Param("leaseExpiresAt") Instant leaseExpiresAt
    );

    /**
     * Finds RUNNING jobs whose lease has expired so they can be recovered safely.
     */
    @Query(value = """
            SELECT * FROM jobs
            WHERE status = 'RUNNING'
              AND lease_expires_at IS NOT NULL
              AND lease_expires_at < :now
            FOR UPDATE SKIP LOCKED
            """, nativeQuery = true)
    List<Job> findExpiredLeaseJobsForUpdate(@Param("now") Instant now);

    /**
     * Fencing check ensures a stale worker cannot renew a lease it no longer owns.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            UPDATE Job j
            SET j.leaseExpiresAt = :newExpiry, j.updatedAt = :now
            WHERE j.id = :jobId
              AND j.status = com.taskforge.entity.JobStatus.RUNNING
              AND j.leaseOwner = :workerId
            """)
    int renewLease(
            @Param("jobId") UUID jobId,
            @Param("workerId") String workerId,
            @Param("newExpiry") Instant newExpiry,
            @Param("now") Instant now
    );
}
