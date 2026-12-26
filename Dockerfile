# Stage 1: Build React + TypeScript frontend (Node 24 matches @firebase engine requirements)
FROM node:24-alpine AS frontend-builder
WORKDIR /app/frontend
COPY package.json bun.lock* ./
RUN npm install --legacy-peer-deps --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts firebase-applet-config.json ./
COPY src ./src
RUN npm run build

# Stage 2: Build Java 21 Spring Boot backend with bundled frontend assets
FROM maven:3.9.9-eclipse-temurin-21 AS backend-builder
WORKDIR /app/backend
COPY backend/pom.xml ./
RUN mvn dependency:go-offline -B --no-transfer-progress
COPY backend/src ./src
COPY --from=frontend-builder /app/frontend/dist ./src/main/resources/static
RUN mvn package -DskipTests -B --no-transfer-progress

# Stage 3: Minimal production runtime image
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN addgroup -S taskforge && adduser -S taskforge -G taskforge
COPY --from=backend-builder /app/backend/target/taskforge-backend-1.0.0.jar app.jar
USER taskforge

ENV PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" || exit 1

ENTRYPOINT ["java", "-XX:+UseContainerSupport", "-XX:MaxRAMPercentage=75.0", "-jar", "app.jar"]
