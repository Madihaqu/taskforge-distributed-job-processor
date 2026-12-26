package com.taskforge.repository;

import com.taskforge.entity.AttemptStatus;
import com.taskforge.entity.JobAttempt;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface JobAttemptRepository extends JpaRepository<JobAttempt, UUID> {
    List<JobAttempt> findByJobIdOrderByAttemptNumberDesc(UUID jobId);
    List<JobAttempt> findByJobIdAndStatus(UUID jobId, AttemptStatus status);
    long countByStatus(AttemptStatus status);
}
