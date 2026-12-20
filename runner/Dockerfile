# Shared native runner: C++ + real JDK compiler/JVM + MySQL CLI client.
# Java version follows the Debian package available in this image; override with a newer
# Temurin-based image when the target JDK release is published for the chosen architecture.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ openjdk-21-jdk-headless default-mysql-client ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 10001 runner
WORKDIR /app
COPY package.json ./
COPY config/codeConfig.js config/
COPY services/code/cppRunner.js services/code/
COPY runner/server.js runner/
COPY runner/javaSqlRunner.js runner/
USER runner
ENV NODE_ENV=production \
    JAVA_COMPILER=javac \
    JAVA=java \
    MYSQL_CLIENT=mysql
EXPOSE 8080
CMD ["node", "runner/server.js"]
