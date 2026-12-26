#!/bin/bash
# round-action.sh <label> : the public registrations:register action end to end (what a Participant's browser calls), 16 at once.
W=/Users/jamesblair/scratch/huia/.claude/worktrees/agent-ac3a586a48bb7a5eb/.bench-ctr
B=/Users/jamesblair/scratch/huia/.claude/worktrees/ctr-bench-ac3a
cd $B
K=$(python3 -c "import json;print(json.load(open('.convex/local/default/config.json'))['adminKey'])")
echo "## $1 — $(date +%H:%M:%S) — load: $(uptime | sed 's/.*load averages: //')"
for cap in 0 100000; do ACTION=1 node $W/conflicts.mjs http://127.0.0.1:3210 "$K" $cap 200 16; done
echo "load after: $(uptime | sed 's/.*load averages: //')"
