#!/bin/bash
cd "$(git rev-parse --show-toplevel)"
for round in 1 2; do
 for v in after before; do
  if [ $v = before ]; then git checkout -- $(git diff --name-only -- convex shared ':!convex/_generated'); else git apply perf-hunt2/subpath-imports.patch; fi
  perf-hunt2/redeploy-wait.sh
  echo "### $v round $round load: $(uptime | sed 's/.*averages: //')"
  (cd perf-hunt2 && node bench-fns.mjs ${1:-40} | grep -v "^wall")
 done
done
git apply perf-hunt2/subpath-imports.patch 2>/dev/null; true
