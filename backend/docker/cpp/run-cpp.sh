#!/bin/sh
set -eu

cp /work/runner.cpp /tmp/runner.cpp
g++ -std=c++20 -O2 /tmp/runner.cpp -o /tmp/runner
exec timeout --signal=KILL --kill-after=1s 3s /tmp/runner
