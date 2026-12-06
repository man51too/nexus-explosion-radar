#!/bin/bash
# Browser verification of hunting view — server must be up (boot it if not)
if ! ss -tln 2>/dev/null | grep -q ':3000 '; then
  echo "[boot] server down — starting"
  setsid nohup /home/z/my-project/scripts/dev-supervisor.sh </dev/null > /dev/null 2>&1 &
  for i in $(seq 1 30); do
    if ss -tln 2>/dev/null | grep -q ':3000 '; then echo "[boot] up after ${i}s"; break; fi
    sleep 1
  done
fi

echo "=== open / ==="
agent-browser open "http://localhost:3000/" 2>&1 | tail -2
agent-browser wait --load networkidle 2>&1 | tail -1

echo "=== navigate to hunting view via JS store state ==="
# The app is a SPA; find nav item 'Opportunity Hunting' and click it
agent-browser snapshot -i 2>&1 | rg -i "hunting|opportunity" | head -4
