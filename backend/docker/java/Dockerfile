FROM eclipse-temurin:21-jdk

RUN apt-get update \
    && apt-get install -y --no-install-recommends coreutils \
    && rm -rf /var/lib/apt/lists/*

COPY run-java.sh /usr/local/bin/codearena-java
RUN chmod 0555 /usr/local/bin/codearena-java
