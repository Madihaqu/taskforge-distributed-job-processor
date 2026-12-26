package com.taskforge.entity;

public enum JobPriority {
    HIGH(3),
    NORMAL(2),
    LOW(1);

    private final int rank;

    JobPriority(int rank) {
        this.rank = rank;
    }

    public int getRank() {
        return rank;
    }
}
