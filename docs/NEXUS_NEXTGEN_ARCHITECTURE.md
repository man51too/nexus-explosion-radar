# NEXUS_NEXTGEN_ARCHITECTURE.md

Verified architecture of NEXUS EXPLOSION RADAR after the NEXTGEN upgrade (2026-12-02). Companion detail: NEXUS_NEXTGEN_ARCHITECTURE_MAP.md (PHASE-0 baseline map — still accurate).

## 1. Runtime topology (unchanged by NEXTGEN, verified running)

```
Platform supervisor → .zscripts/dev.sh
  ├─ Next.js 16.1.3 dev (:3000) — UI (single page `/`), 36 API routes, scanner via instrumentation
  └─ mini-services/realtime (:3003, bun --hot) — socket.io read-only pulse
SQLite WAL db/custom.db — writer: scanner; reader: realtime + API routes
Caddy gateway — /?XTransformPort=<port> for cross-service
```

## 2. NEXTGEN additions to the architecture

### 2.1 DB resilience layer (M0) — `src/lib/nexus/dbresilience.ts`
Scheduled every 60 s as the `dbMaintenance` cycle:
1. **Sanity probe** — cheap `COUNT(*)` on a hot table; corruption (malformed/corrupt) is logged as a CRITICAL SystemEvent instead of silently killing all write cycles (the exact failure mode found in PHASE 0).
2. **WAL checkpoint** — passive checkpoint every 10 min keeps `-wal` bounded between auto-checkpoints.
3. **Daily backup** — consistent online snapshot via `VACUUM INTO db/backups/custom-YYYY-MM-DD.db`, 7-day retention.

Rationale: PHASE-0 audit found the live DB corrupted (index + B-tree). Root cause under this workload is sustained write amplification + hard process kills; the resilience layer bounds the blast radius and guarantees restore points.

### 2.2 Three-level scan architecture (M1) — user directive made explicit
`Token.scanProfile` (additive column, indexed) computed by a pure, testable function of (tier, supportLevel) in `scanner-v3.ts`:

| Profile | Rule (measured, not claimed) | Cadence |
|---|---|---|
| `WIDE_DISCOVERY` | everything else (tiers D/I, L0–L1) | 45 min / 6 h heartbeat |
| `ACTIVE_MONITORING` | supportLevel ≥ 2 AND tier ∈ {A,B,C,E,F,G,H} | tier interval 3–30 min, dispatcher-eligible |
| `DEEP_ANALYSIS` | supportLevel ≥ 4 (liquidity + activity confirmed) | full engine treatment (security, structure, whale, ML, forecasts) |

Measured at upgrade time: WIDE 25,972 · ACTIVE 3,844 · DEEP 174 · unassigned (inactive/archived) — reported separately, never conflated.

Surfaced in: `/api/nexus/universe` (byScanProfile), `/api/nexus/coverage` (byScanProfile), Universe view (dedicated section), rule/screener field whitelist (`scanProfile ==/!=`).

### 2.3 New intelligence surfaces (M15/M17)
- **Market Heatmap** — `/api/nexus/heatmap` + view: real active priced tiles (size ∝ metric, color = 24h change), market breadth over the explicitly-defined priced active set.
- **Data Quality** — `/api/nexus/data-quality` + view: freshness ladder, confidence bands, price conflicts, per-source health, per-cycle telemetry.
- **Manual Portfolio Analytics** — `/api/nexus/portfolio` + view + `ManualHolding` model: user-entered holdings; value/P&L/concentration (HHI)/exposure/stress scenarios computed from live prices + real snapshot history; UNPRICED handled honestly; no keys, no trading.

## 3. Data flow (unchanged core, verified)

connector (nexusFetch: backoff + circuit breaker + rate budget + cache) → normalizer (scanner.ts / discovery.ts) → canonical Token (`chain:address` id, never symbol-merge) → tier/profile/freshness cycles → 18 engines → signals/forecasts/alerts → API (server-side pagination) → UI (55→58 views) + socket.io pulse.

## 4. Extension points
- New source = connector module + ApiSource row + cycle (no schema change).
- New analysis = engine module (+ optional model) + view + i18n keys.
- New profile rule = edit `computeScanProfile` (pure function, immediately testable).

## 5. Deliberate non-changes
- **No DB migration** — SQLite measured at 35 MB, queries 5–20 ms at 30k rows; migration not justified (per directive §18).
- **No new infrastructure** — no Redis/queue/workers; bounded in-process scheduler remains appropriate for measured load.
- **No live trading** — analytical/paper only, per directive §8/§14.
