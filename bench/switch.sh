#!/bin/bash
# switch.sh before|after : put the bench worktree's app code at af04e042 (before) or this worktree's working copy (after), wait for the push.
set -e
W=/Users/jamesblair/scratch/huia/.claude/worktrees/agent-ac3a586a48bb7a5eb
B=/Users/jamesblair/scratch/huia/.claude/worktrees/ctr-bench-ac3a
cd $B
K=$(python3 -c "import json;print(json.load(open('.convex/local/default/config.json'))['adminKey'])")
for i in 1 2 3; do node -e 'const {ConvexHttpClient}=require("convex/browser");const c=new ConvexHttpClient("http://127.0.0.1:3210");c.setAdminAuth(process.argv[1]);c.mutation("benchCapacity:clearCounts",{}).then(n=>console.log("cleared",n),e=>console.log("clear failed",String(e).slice(0,100)))' "$K"; done
before_ready=$(grep -c "Convex functions ready" $W/.bench-ctr/dev.log || true)
if [ "$1" = before ]; then
  git checkout -q af04e042 -- convex shared src
  rm -f convex/lib/writeConflicts.ts convex/writeConflicts.test.ts convex/notifications/registrationNotification.ts
else
  rsync -a --delete --exclude _generated --exclude benchCapacity.ts $W/convex/ $B/convex/
  rsync -a --delete $W/shared/ $B/shared/
fi
# Common baseline for both: #1008's sharded registrationDays, so the org-wide daily rollup row doesn't hide same-Event conflicts.
patch -p1 --forward -s < $W/.bench-ctr/pr1008.patch || true
sed -i '' 's/countRegistrationDays(ctx, event.orgId, \[reg.createdDay\], -1)/countRegistrationDays(ctx, event.orgId, [reg], -1)/' convex/registrations.ts
find convex -name "*.rej" -delete; find convex -name "*.orig" -delete
cp $W/.bench-ctr/module.$1.ts.txt convex/benchCapacity.ts
sleep 4
for i in $(seq 1 150); do
  sleep 2
  last=$(grep -v "^\s*$" $W/.bench-ctr/dev.log | tail -1)
  now_ready=$(grep -c "Convex functions ready" $W/.bench-ctr/dev.log || true)
  if [ "$now_ready" -gt "$before_ready" ] && echo "$last" | grep -q "Convex functions ready"; then sleep 3; last2=$(grep -v "^\s*$" $W/.bench-ctr/dev.log | tail -1); [ "$last" = "$last2" ] && { echo "live: $1 ($last)"; exit 0; }; fi
  if echo "$last" | grep -q "✖"; then echo "push failed"; tail -30 $W/.bench-ctr/dev.log; exit 1; fi
done
echo timeout; exit 1
