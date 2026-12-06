#!/bin/bash
echo "=== click hunting nav ==="
agent-browser click @e43 2>&1 | tail -1
sleep 3
agent-browser wait --load networkidle 2>&1 | tail -1
echo "=== hunting view content ==="
agent-browser snapshot 2>&1 | rg -i "شکار|تحت نظر|نزدیک‌ترین|کاندید|WATCH|WATCHLIST" | head -20
echo "=== text evidence ==="
agent-browser snapshot 2>&1 | head -40 | tail -25
