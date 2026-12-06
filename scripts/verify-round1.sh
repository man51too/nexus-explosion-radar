#!/bin/bash
# One-shot verification: boot server, wait for first signals cycle, verify WATCH signals flow
cd /home/z/my-project
echo "=== [1] starting dev server (detached) ==="
setsid nohup /home/z/my-project/scripts/dev-supervisor.sh </dev/null > /dev/null 2>&1 &

# wait for port 3000
for i in $(seq 1 30); do
  if ss -tln 2>/dev/null | grep -q ':3000 '; then echo "port 3000 UP after ${i}s"; break; fi
  sleep 1
done

echo "=== [2] waiting for first SIGNALS cycle (boot+15s kick, ~40s run) ==="
sleep 75

echo "=== [3] health ==="
curl -s -m 60 "http://localhost:3000/api/nexus/health" -w "\nHTTP %{http_code}\n" | head -c 300

echo ""
echo "=== [4] signals cycle result (dev.log) ==="
rg "NEXUS" /home/z/my-project/dev.log | tail -8

echo "=== [5] WATCH signals via API ==="
curl -s -m 60 "http://localhost:3000/api/nexus/signals?type=WATCH&status=live" -w "\nHTTP %{http_code}\n" | head -c 1200

echo ""
echo "=== [6] live signals all types (counts) ==="
curl -s -m 60 "http://localhost:3000/api/nexus/signals?status=live&pageSize=1" | head -c 300

echo ""
echo "=== [7] screener candidates board source ==="
curl -s -m 60 "http://localhost:3000/api/nexus/screener?sort=opportunityScore&minScore=50&risk=exclude-critical&pageSize=3" | head -c 400
