#!/bin/bash
# NEXUS dev-server supervisor — keeps exactly one instance on port 3000.
# Restarts on crash; exits if another instance already listens on 3000.
cd /home/z/my-project

while true; do
  # if something else already listens on 3000, do nothing
  if ss -tln 2>/dev/null | grep -q ':3000 '; then
    sleep 15
    continue
  fi
  echo "[supervisor] $(date '+%F %T') starting next dev" >> /tmp/nexus-supervisor.log
  bun run dev >> /tmp/nexus-dev.log 2>&1
  code=$?
  echo "[supervisor] $(date '+%F %T') dev exited code=$code — respawning in 3s" >> /tmp/nexus-supervisor.log
  sleep 3
done
