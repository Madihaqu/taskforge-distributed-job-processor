package com.taskforge.worker;

import com.taskforge.entity.Job;

import java.util.Comparator;

/**
 * Priority scheduling comparator matching the PostgreSQL composite index ordering:
 *   ORDER BY priority_rank DESC, scheduled_at ASC, created_at ASC
 *
 * Used for in-memory PriorityBlockingQueue testing/analysis. In production, PostgreSQL's
 * B-tree composite index plus SELECT ... FOR UPDATE SKIP LOCKED provides the same ordering
 * durably and safely across multiple application instances.
 */
public class PriorityJobComparator implements Comparator<Job> {
    @Override
    public int compare(Job a, Job b) {
        int byPriority = Integer.compare(b.getPriorityRank(), a.getPriorityRank());
        if (byPriority != 0) {
            return byPriority;
        }
        int byScheduled = a.getScheduledAt().compareTo(b.getScheduledAt());
        if (byScheduled != 0) {
            return byScheduled;
        }
        return a.getCreatedAt().compareTo(b.getCreatedAt());
    }
}
