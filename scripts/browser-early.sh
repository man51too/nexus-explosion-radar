#!/bin/bash
echo "=== click early warnings nav ==="
agent-browser click @e42 2>&1 | tail -1
sleep 3
agent-browser wait --load networkidle 2>&1 | tail -1
echo "=== early view content ==="
agent-browser snapshot 2>&1 | rg -i "مرکز هشدار|هیچ سیگنال|نزدیکترین|روی دروازه" | head -8
echo "=== check for empty-block or candidates ==="
agent-browser snapshot 2>&1 | rg "boden|RLUSD|META|billy" | head -4
agent-browser screenshot /tmp/early-view.png 2>&1 | tail -1
