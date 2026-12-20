#!/bin/sh
set -eu

mkdir -p /tmp/java-classes
cp /work/Solution.java /tmp/Solution.java
cp /work/JavaRunner.java /tmp/JavaRunner.java
javac -d /tmp/java-classes /tmp/Solution.java /tmp/JavaRunner.java
exec timeout --signal=KILL --kill-after=1s 3s java -cp /tmp/java-classes JavaRunner
