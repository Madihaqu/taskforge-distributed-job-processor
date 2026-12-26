package com.taskforge.worker;

import com.taskforge.entity.Job;
import com.taskforge.entity.JobType;

import java.util.Map;

public interface TaskHandler {
    JobType supports();
    Map<String, Object> execute(Job job, int attemptNumber) throws Exception;
}
