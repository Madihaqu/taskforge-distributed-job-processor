package com.taskforge.repository;

import com.taskforge.entity.JobExecutionLog;
import com.taskforge.entity.LogLevel;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface JobExecutionLogRepository extends JpaRepository<JobExecutionLog, Long> {
    List<JobExecutionLog> findByJobIdOrderByCreatedAtAsc(UUID jobId);
    List<JobExecutionLog> findByLevelOrderByCreatedAtDesc(LogLevel level, Pageable pageable);
    List<JobExecutionLog> findAllByOrderByCreatedAtDesc(Pageable pageable);
}
