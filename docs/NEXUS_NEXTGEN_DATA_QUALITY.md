# NEXUS_NEXTGEN_DATA_QUALITY.md

Measured data-quality posture (2026-12-02, live endpoint `GET /api/nexus/data-quality`). The NEXTGEN upgrade added a dedicated Data Quality view surfacing all of the following — nothing below is hidden in logs.

## 1. Freshness state machine (per asset, recomputed every 2 min)

States: LIVE (≤10 min) · DELAYED · STALE (>2 h) · PARTIAL (price only) · CONFLICTING (cross-source divergence > 5%) · LOW_CONFIDENCE (< 40) · UNAVAILABLE (no price / > 24 h).

Measured distribution: LIVE 3,954 · CONFLICTING 72 · UNAVAILABLE 25,967 · stale-active 0 · unpriced-active 1.

The large UNAVAILABLE share is the **wide-discovery layer by design** (25,972 assets on low-frequency heartbeat) — it is never displayed as live coverage.

## 2. Cross-source conflict detection

- `priceConflictPct` + `sourcesAgree` stored per asset when ≥ 2 independent sources price the same canonical asset
- 72 assets currently CONFLICTING (>5% divergence) — surfaced with state badges in every table, never silently averaged

## 3. Confidence bands (measured)

HIGH (≥70): 364 · MEDIUM (40–70): 29,421 · LOW (<40): 0 · UNKNOWN: 206

## 4. Source health

Live per-source registry (status, last success/error, consecutive fails, avg latency, call/error counts) — see NEXUS_NEXTGEN_CONNECTOR_MATRIX.md. GeckoTerminal breaker currently open (honest DOWN); Ethereum/Polygon RPC DEGRADED. Every status is user-visible in Sources + Data Quality views.

## 5. Cycle telemetry

Per-cycle ScannerRun rows: status (OK/ERROR/SKIPPED), duration, tokens scanned, new tokens, error JSON. Measured sample: ASSET_TIERS avg 49.9 s / 60 k assets; TIER1 avg 33.5 s; SIGNALS avg 79.3 s; GLOBAL_DISCOVERY avg 43.5 s. Errors in the last 24 h: 0 system errors, 1 CG rate-limit warning (backoff handled).

## 6. Quality policies

- Stale data is labeled stale everywhere it appears (7-state badges); never shown as live
- Missing data lowers confidence — it never auto-generates a negative signal (per directive §10)
- Rule/screener filters expose `freshnessState` and `dataConfidence` so users can exclude low-quality data explicitly
- Duplicate identity protection: canonical `chain:address` ids; 4,969 duplicate symbols never merged; ambiguous market links left unlinked with recorded ambiguity

## 7. Known quality gaps (honest)

- Wallet-intelligence layer (L5) is thin: 115 wallets, 2 whale events — needs accumulated observations
- OHLCV history exists for only 48 series; deep backtests are limited to those assets until history accumulates
- Two RPC endpoints degraded; chains relying on them show reduced on-chain coverage (flagged, not hidden)

## 8. INCIDENT 2026-12-03 — corrupted index → dead whale/consensus pipeline (RESOLVED)

**Symptom**: Signals + opportunity views starved (near-zero live signals, 0 confirmed
triggers ever, composite scores compressed to the 30–50 band).

**Root cause chain** (verified against live data):
1. `Token_cgRank_lastUpdated_idx` corrupted (~12:00 UTC; SQLite error 779
   "database disk image is malformed") — 23 integrity violations, all index-level;
   table data 100% intact.
2. Every TIER3 cycle failed (upsert + whale scan error path) → whale feed dead for 12 h
   (last WhaleActivity 12.2 h old, 10 rows total).
3. `cycleConsensus` reads recent whale BUYs → zero input → SmartMoneyConsensus never
   populated → SMART_MONEY (20% weight) + WHALE (15% weight) always null.
4. Coverage-aware renormalization kept composites honest but capped: only 1 of 5,732
   fresh active tokens scored ≥ 65 (early-warning threshold); 0 ≥ 80 (confirmed).
5. Silent-failure amplifiers: TIER3 per-pair whale errors were swallowed; SIGNALS-cycle
   token-score updates use `.catch(() => {})`.

**Resolution**:
- Consistent pre-repair backup: `db/backups/custom-pre-reindex-20261203_023210.db`
  (VACUUM INTO + REINDEX-verified) — restore point per NEXUS_NEXTGEN_ROLLBACK_GUIDE.md
- `REINDEX Token_cgRank_lastUpdated_idx` on live DB → `PRAGMA integrity_check` = ok;
  WAL checkpoint TRUNCATE applied.
- dbresilience.ts now **auto-heals**: probe failure matching /malformed|corrupt/ triggers
  targeted `PRAGMA integrity_check(200)` → parse corrupted index names → REINDEX each →
  verify → SystemEvent log (rate-limited to 1 attempt / 10 min; non-index corruption is
  NOT auto-repaired — logs CRITICAL with restore instructions instead).
- Whale scan coverage tuned (root-cause starvation): 3→10 pairs/cycle, lookback 150→900
  blocks (full top-60 rotation ≈ 12 min; every supported chain covered with overlap;
  idempotent txHash upserts absorb the overlap; `eth_getLogs` chunked at 450 blocks with
  endpoint-skew guard).
- Whale scan failures are now logged per-pair (no more silent death).

**Post-repair verification (measured)**:
- TIER3 OK every 120 s cycle (previously ERROR every cycle)
- SIGNALS cycle generated 6 new EARLY_WARNING signals within the first hour (0/h before)
- Live signals: 6 ACTIVE; radar: 5,582 active scored assets, top of book visible
- Score band 60–70: 10 tokens (was 7); ≥65: 2 (was 1) — recovering as whale/structure
  evidence re-accumulates; WHALE_FLOW/SMART_MONEY families activate on real whale flow
  only (no synthetic data, per §10)
- Confirmed triggers remain 0 until a genuine ≥80 composite with structure/flow
  confirmation appears — that bar is the documented methodology, not a defect.

**Verification of decode path** (manual, AAPLc/USDC pool on Base): 23 V3 swaps in
1,800 blocks decoded to correct USD values (largest $3.6k — honestly below the $10k
whale threshold; no qualifying swaps in window ≠ scanner broken).
