package com.taskforge.worker;

import com.taskforge.entity.Job;
import com.taskforge.entity.JobType;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;

@Component
public class BuiltInTaskHandlers {

    @Component
    public static class ReportGenerationHandler implements TaskHandler {
        @Override public JobType supports() { return JobType.REPORT_GENERATION; }

        @Override
        public Map<String, Object> execute(Job job, int attemptNumber) throws Exception {
            int rows = Math.min(50_000, Math.max(100, Integer.parseInt(
                    String.valueOf(job.getPayload().getOrDefault("rowCount", 1250)))));
            String format = String.valueOf(job.getPayload().getOrDefault("format", "CSV")).toUpperCase();
            Thread.sleep(600);
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((job.getId() + ":" + rows + ":" + attemptNumber).getBytes(StandardCharsets.UTF_8));
            String checksum = HexFormat.of().formatHex(digest).substring(0, 16);
            return Map.of(
                    "reportFormat", format,
                    "rowsProcessed", rows,
                    "sha256Prefix", checksum,
                    "generatedAt", Instant.now().toString()
            );
        }
    }

    @Component
    public static class TextProcessingHandler implements TaskHandler {
        @Override public JobType supports() { return JobType.TEXT_PROCESSING; }

        @Override
        public Map<String, Object> execute(Job job, int attemptNumber) throws Exception {
            String text = String.valueOf(job.getPayload().getOrDefault("text", "TaskForge distributed job scheduler"));
            Thread.sleep(400);
            String[] tokens = text.toLowerCase().replaceAll("[^a-z0-9\\s]", " ").trim().split("\\s+");
            Set<String> unique = new HashSet<>(Arrays.asList(tokens));
            return Map.of("characterCount", text.length(), "wordCount", tokens.length, "uniqueWords", unique.size());
        }
    }

    @Component
    public static class DataTransformationHandler implements TaskHandler {
        @Override public JobType supports() { return JobType.DATA_TRANSFORMATION; }

        @Override
        public Map<String, Object> execute(Job job, int attemptNumber) throws Exception {
            double multiplier = Double.parseDouble(String.valueOf(job.getPayload().getOrDefault("multiplier", 1.15)));
            Thread.sleep(450);
            List<Double> transformed = List.of(14.0, 28.0, 42.0, 35.0, 64.0).stream()
                    .map(v -> Math.round(v * multiplier * 100.0) / 100.0).toList();
            double sum = transformed.stream().mapToDouble(Double::doubleValue).sum();
            return Map.of("multiplier", multiplier, "transformedSample", transformed, "sum", sum);
        }
    }

    @Component
    public static class NotificationDeliveryHandler implements TaskHandler {
        @Override public JobType supports() { return JobType.NOTIFICATION_DELIVERY; }

        @Override
        public Map<String, Object> execute(Job job, int attemptNumber) throws Exception {
            String channel = String.valueOf(job.getPayload().getOrDefault("channel", "EMAIL"));
            String recipient = String.valueOf(job.getPayload().getOrDefault("recipient", "ops@taskforge.internal"));
            Thread.sleep(350);
            return Map.of("simulated", true, "channel", channel, "recipient", recipient, "deliveredAt", Instant.now().toString());
        }
    }

    @Component
    public static class ControlledFailureHandler implements TaskHandler {
        @Override public JobType supports() { return JobType.CONTROLLED_FAILURE; }

        @Override
        public Map<String, Object> execute(Job job, int attemptNumber) throws Exception {
            int failUntil = Integer.parseInt(String.valueOf(job.getPayload().getOrDefault("failUntilAttempt", 99)));
            String reason = String.valueOf(job.getPayload().getOrDefault("failureReason", "Simulated transient failure (503)"));
            Thread.sleep(400);
            if (attemptNumber <= failUntil) {
                throw new IllegalStateException(reason + " (attempt #" + attemptNumber + ")");
            }
            return Map.of("recoveredOnAttempt", attemptNumber, "outcome", "Succeeded after transient failures");
        }
    }
}
