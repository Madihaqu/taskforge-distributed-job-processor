package com.taskforge.service;

import com.taskforge.entity.JobStatus;
import com.taskforge.exception.InvalidStateTransitionException;
import org.springframework.stereotype.Component;

import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/**
 * Enforces legal job lifecycle transitions to prevent invalid or conflicting states.
 */
@Component
public class JobStateMachine {

    private static final Map<JobStatus, Set<JobStatus>> TRANSITIONS = new EnumMap<>(JobStatus.class);

    static {
        TRANSITIONS.put(JobStatus.PENDING, EnumSet.of(JobStatus.RUNNING, JobStatus.SCHEDULED, JobStatus.CANCELLED));
        TRANSITIONS.put(JobStatus.SCHEDULED, EnumSet.of(JobStatus.PENDING, JobStatus.RUNNING, JobStatus.CANCELLED));
        TRANSITIONS.put(JobStatus.RUNNING, EnumSet.of(JobStatus.SUCCEEDED, JobStatus.RETRYING, JobStatus.FAILED, JobStatus.PENDING));
        TRANSITIONS.put(JobStatus.RETRYING, EnumSet.of(JobStatus.RUNNING, JobStatus.FAILED, JobStatus.CANCELLED));
        TRANSITIONS.put(JobStatus.FAILED, EnumSet.of(JobStatus.PENDING, JobStatus.CANCELLED));
        TRANSITIONS.put(JobStatus.CANCELLED, EnumSet.of(JobStatus.PENDING));
        TRANSITIONS.put(JobStatus.SUCCEEDED, EnumSet.noneOf(JobStatus.class));
    }

    public boolean canTransition(JobStatus from, JobStatus to) {
        return TRANSITIONS.getOrDefault(from, Set.of()).contains(to);
    }

    public void validateTransition(JobStatus from, JobStatus to) {
        if (!canTransition(from, to)) {
            throw new InvalidStateTransitionException(
                    "Invalid job status transition from " + from + " to " + to
            );
        }
    }
}
