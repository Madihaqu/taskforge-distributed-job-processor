package com.taskforge;

import com.taskforge.entity.JobStatus;
import com.taskforge.exception.InvalidStateTransitionException;
import com.taskforge.service.JobStateMachine;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class JobStateMachineTest {
    private final JobStateMachine sm = new JobStateMachine();

    @Test
    void allowsValidLifecycleTransitions() {
        assertTrue(sm.canTransition(JobStatus.PENDING, JobStatus.RUNNING));
        assertTrue(sm.canTransition(JobStatus.PENDING, JobStatus.CANCELLED));
        assertTrue(sm.canTransition(JobStatus.SCHEDULED, JobStatus.RUNNING));
        assertTrue(sm.canTransition(JobStatus.RUNNING, JobStatus.SUCCEEDED));
        assertTrue(sm.canTransition(JobStatus.RUNNING, JobStatus.RETRYING));
        assertTrue(sm.canTransition(JobStatus.RUNNING, JobStatus.FAILED));
        assertTrue(sm.canTransition(JobStatus.RUNNING, JobStatus.PENDING)); // lease recovery
        assertTrue(sm.canTransition(JobStatus.FAILED, JobStatus.PENDING)); // DLQ requeue
    }

    @Test
    void rejectsIllegalTransitions() {
        assertFalse(sm.canTransition(JobStatus.SUCCEEDED, JobStatus.PENDING));
        assertFalse(sm.canTransition(JobStatus.SUCCEEDED, JobStatus.CANCELLED));
        assertFalse(sm.canTransition(JobStatus.RUNNING, JobStatus.CANCELLED));
        assertThrows(
                InvalidStateTransitionException.class,
                () -> sm.validateTransition(JobStatus.SUCCEEDED, JobStatus.RUNNING)
        );
    }
}
