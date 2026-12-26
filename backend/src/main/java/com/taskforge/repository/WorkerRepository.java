package com.taskforge.repository;

import com.taskforge.entity.Worker;
import com.taskforge.entity.WorkerState;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface WorkerRepository extends JpaRepository<Worker, String> {
    List<Worker> findAllByOrderByIdAsc();
    long countByStateIn(List<WorkerState> states);
}
