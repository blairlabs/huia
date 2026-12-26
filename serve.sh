#!/bin/bash
# serve.sh <dist>: copy a build into the worktree dist and restart vp preview on 4455; kills only PIDs this script recorded
W=/Users/jamesblair/Projects/huia/.claude/worktrees/agent-ac72a4c802f410609; P=/Users/jamesblair/Projects/huia/.claude/worktrees/agent-ac72a4c802f410609/.perf
for f in preview.pid preview-listener.pid; do [ -f $P/$f ] && kill $(cat $P/$f) 2>/dev/null; done
while lsof -nP -iTCP:4455 -sTCP:LISTEN >/dev/null; do sleep 0.5; done
rm -rf $W/dist && cp -R "$1" $W/dist
cd $W && VITE_APP_URL=https://localhost:4655 ./node_modules/.bin/vp preview --port 4455 --strictPort > $P/preview.log 2>&1 &
echo $! > $P/preview.pid
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:4455/ && break; sleep 0.5; done
lsof -t -nP -iTCP:4455 -sTCP:LISTEN > $P/preview-listener.pid
