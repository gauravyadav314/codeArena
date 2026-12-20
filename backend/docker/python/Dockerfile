FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends coreutils \
    && rm -rf /var/lib/apt/lists/*

COPY run-python.sh /usr/local/bin/codearena-python
RUN chmod 0555 /usr/local/bin/codearena-python
