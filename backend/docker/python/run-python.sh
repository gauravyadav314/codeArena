#!/bin/sh
set -eu

exec timeout --signal=KILL --kill-after=1s 3s /usr/local/bin/python3 /work/runner.py
