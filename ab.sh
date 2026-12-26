#!/bin/bash
# ab.sh <tag> <rounds> <builds...>: interleaved runs of regtest.cjs, appended to results-<tag>.txt
P=/Users/jamesblair/Projects/huia/.claude/worktrees/agent-ac72a4c802f410609/.perf; export PWC=/Users/jamesblair/Projects/huia/.claude/worktrees/agent-ac72a4c802f410609/node_modules/playwright-core BASE=https://localhost:4655
tag=$1; rounds=$2; shift 2
for r in $(seq 1 $rounds); do for v in "$@"; do
  $P/serve.sh $P/dist-$v
  for u in /events/kids-coding-club /events/kids-coding-club/register /events/midwinter-dinner; do curl -sk -o /dev/null https://localhost:4655$u; done
  ls $P/dist-$v/client/assets | grep "\.js$" | xargs -P 8 -I{} curl -sk -H "accept-encoding: br" -o /dev/null https://localhost:4655/assets/{}
  LABEL=$v node $P/regtest.cjs click
  LABEL=$v WAIT=3000 node $P/regtest.cjs click
  LABEL=$v node $P/regtest.cjs register
  LABEL=$v node $P/regtest.cjs waitlist
  LABEL=$v PROFILE=slow4g_cpu4 node $P/regtest.cjs click
done; done >> $P/results-$tag.txt 2>&1
echo DONE >> $P/results-$tag.txt
