#!/bin/bash
# wait for the next "functions ready" after a file change
cd "$(git rev-parse --show-toplevel)"
n=$(grep -c "functions ready" perf-hunt2/convex-dev.log)
until [ $(grep -c "functions ready" perf-hunt2/convex-dev.log) -gt $n ]; do sleep 1; done; sleep 2
