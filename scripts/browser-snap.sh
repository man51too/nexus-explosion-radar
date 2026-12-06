#!/bin/bash
if ! ss -tln 2>/dev/null | grep -q ':3000 '; then
  echo "[boot] server down — starting"
  setsid nohup /home/z/my-project/scripts/dev-supervisor.sh </dev/null > /dev/null 2>&1 &
  for i in $(seq 1 30); do
    if ss -tln 2>/dev/null | grep -q ':3000 '; then break; fi; sleep 1
  done
fi
echo "=== snapshot interactive (search nav) ==="
agent-browser snapshot -i 2>&1 | head -50
