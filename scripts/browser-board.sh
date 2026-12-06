#!/bin/bash
echo "=== candidates board section ==="
agent-browser snapshot 2>&1 | rg -i "نزدیکترین به تریگر|امتیاز تا دروازه|روی دروازه|خانواده تخمینی" | head -8
echo "=== candidates rows sample ==="
agent-browser snapshot 2>&1 | rg "boden|RLUSD|META|billy" | head -5
echo "=== errors? ==="
agent-browser errors 2>&1 | head -5
echo "=== screenshot ==="
agent-browser screenshot /tmp/hunting-view.png 2>&1 | tail -1
