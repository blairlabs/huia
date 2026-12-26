#!/bin/bash
# round.sh <label> : conflicts (unlimited and limited Events) and list timing against whatever code is live.
W=/Users/jamesblair/scratch/huia/.claude/worktrees/agent-ac3a586a48bb7a5eb/.bench-ctr
B=/Users/jamesblair/scratch/huia/.claude/worktrees/ctr-bench-ac3a
cd $B
K=$(python3 -c "import json;print(json.load(open('.convex/local/default/config.json'))['adminKey'])")
U=http://127.0.0.1:3210
echo "## $1 — $(date +%H:%M:%S) — load: $(uptime | sed 's/.*load averages: //')"
for c in 8 16; do
  for cap in 0 100000; do node $W/conflicts.mjs $U "$K" $cap 200 $c; done
done
node -e 'const {ConvexHttpClient}=require("convex/browser");const c=new ConvexHttpClient(process.argv[1]);c.setAdminAuth(process.argv[2]);(async()=>{for(const n of [170,170,170]) await c.mutation("benchCapacity:seedEvents",{n,unlimitedEvery:3});})()' $U "$K"
node $W/listbench.mjs $U "$K" 40
echo "load after: $(uptime | sed 's/.*load averages: //')"
