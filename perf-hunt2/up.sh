#!/bin/bash
# start convex dev + logs for this worktree, recording PIDs
cd "$(git rev-parse --show-toplevel)"
CONVEX_AGENT_MODE=anonymous nohup node_modules/.bin/convex dev --typecheck disable > perf-hunt2/convex-dev.log 2>&1 &
echo $! > perf-hunt2/convex-dev.pid
until grep -q "functions ready" perf-hunt2/convex-dev.log; do sleep 1; done
CONVEX_AGENT_MODE=anonymous nohup node_modules/.bin/convex logs --success --jsonl > perf-hunt2/logs.jsonl 2>&1 &
echo $! > perf-hunt2/logs.pid
sleep 3
