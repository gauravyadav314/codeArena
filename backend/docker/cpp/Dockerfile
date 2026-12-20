FROM gcc:14-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends coreutils \
    && rm -rf /var/lib/apt/lists/*

COPY run-cpp.sh /usr/local/bin/codearena-cpp
RUN chmod 0555 /usr/local/bin/codearena-cpp
