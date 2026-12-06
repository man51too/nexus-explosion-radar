# SCORING_METHODOLOGY.md — NEXUS EXPLOSION RADAR

Every score is a deterministic computation over live API data. No random values, no manual overrides.
Source of truth: `src/lib/nexus/engines/` (anomaly, accumulation, liquidity, structure, risk, scoring, signals).

## 1. Volume Anomaly Score (SECTION 07) — engines/anomaly.ts
Inputs: DEX Screener m5/h1/h6/h24 volume aggregates + our own `TokenSnapshot` history (≥6 points).
- **Robust Z-Score** = (x − median) / (1.4826·MAD) on 1h volume history — outlier-resistant
- **Classic Z-Score** = (x − mean)/σ (reported alongside)
- **Intra-window surge**: v5 vs uniform-hour expectation (v1/12), v1 vs v6/6, v6 vs v24/4
- **Buy/Sell pressure** = buys₁ₕ / (buys+sells)₁ₕ
- **Volume–price divergence**: surge >1.8× with |Δprice₁ₕ| <2% → `VOLUME_UP_PRICE_FLAT`
- **Wash suspicion**: v24/liquidity > 8× or >3× scaling; symmetric buy/sell counts (bot pattern)
Weights: robustZ 35% · surge 25% · pressure 20% · divergence 20% (max score caps at 100).

## 2. Accumulation Score (SECTION 08) — engines/accumulation.ts
- Net buy ratio 1h (28%) and 24h (17%) — tx-weighted, minimum sample gates
- Buyer-rate growth (20%): (buys₁ₕ/1)/(buys₂₄/24) vs daily average
- Price stability during volume (15%): 100 − 10·|Δprice₁ₕ|
- Liquidity trend from snapshot halves (±10/−8): RISING / STABLE / FALLING
Classification: DISTRIBUTION overrides when sell-side dominates (netRatio<0.35 & ≥20 txns, or −25%/6h with weak 24h ratio); else ADVANCED ≥80 · STRONG ≥62 · POSSIBLE ≥45 · WEAK ≥28.

## 3. Liquidity Score (SECTION 06) — engines/liquidity.ts
- Absolute pool liquidity 50% ($3k→0 … $250k→100)
- Liquidity/MarketCap ratio 30% (0.5%→0 … 5%→100)
- Turnover health 20% (0.1–2× healthy; >8× wash-suspicious; <0.02× dead)

## 4. Trade Impact Simulator
Constant-product (Uniswap V2) model with quote reserve = TVL/2:
`dx = x·dy/(y+dy)`, post-swap price `= (y+dy)/(x−dx)`, round-trip = buy→sell with fees (30 bps). Documented limitation: V3 concentrated pools differ inside the active range.

## 5. Market Structure (SECTION 09) — engines/structure.ts
1h real candles (GeckoTerminal): EMA20/50/200, RSI(14), MACD(12,26,9), ATR%, VWAP, swing-based S/R (nearest swing high above / low below), structure HH/HL vs LH/LL, Bollinger-width percentile (compression <20th pct), volume confirmation (last-5 vs prior-20 average).
**Breakout score** = proximity-to-resistance 35 + compression 25 + trend 20 (−10 downtrend) + MACD hist>0 10 + RSI sweet-spot 10 + volume pickup 10.

## 6. Token Risk (SECTION 10) — engines/risk.ts
GoPlus flags (EVM): honeypot +30(critical) · mintable +15 · hidden owner +15 · freezable +15 · cannot-buy +30 · proxy +8 · pausable +8 · blacklist +8 · buy/sell tax >10%/30% +15/+30 · LP unlocked +15 · top-10 holders >35%/60% +15/+30 · creator >5% +15.
Derived (all chains): liquidity <$5k +15 / <$15k +8 · age <6h +8 / <1h +15 · ±300% 24h moves +8/+15 · wash-suspicion ≥70 +15 / ≥40 +8.
Levels: critical ≥75 · high ≥50 · medium ≥28 · low. Critical risk **blocks** signal generation.

## 7. Composite Opportunity Score (SECTION 12) — engines/scoring.ts
| Component | Weight |
|---|---|
| Whale & Smart Money | 20% |
| Liquidity & Squeeze | 20% |
| Volume & Order Flow | 15% |
| Wallet Accumulation | 15% |
| Market Structure | 10% |
| Market Quality (inverse risk + wash-free) | 10% |
| Catalysts (news matches 48h) | 5% |
| Relative Strength (vs market median 24h) | 5% |

Missing components are **excluded with weight renormalization** (never zero-filled). `Coverage` = share of available weight; `Confidence` = 40% coverage + 30% freshness (20/120-min staleness bands) + 30% engine confidences.

Whale component (20%): net whale flow / pool liquidity (mapped 0→0.25), participation ratio ×0.2, +5 bonus for ≥3 independent wallets; outflow penalizes (×−0.5).

## 8. Signals (SECTION 13) — engines/signals.ts
Evidence families: WHALE_FLOW · VOLUME_ANOMALY · ACCUMULATION · LIQUIDITY · STRUCTURE · CATALYST · RELATIVE_STRENGTH · RISK_SAFE.
- **EARLY_WARNING**: composite ≥65, ≥2 families, risk ≠ critical, fresh data (<20 min)
- **CONFIRMED_TRIGGER**: composite ≥80, ≥3 families, STRUCTURE or order-flow confirmation, liquidity ≥$15k, risk ≤ medium, confidence ≥55
Lifecycle: ACTIVE → (price +15% or re-evaluation) CONFIRMED → RESOLVED at TTL (12h early / 24h confirmed) with outcome {MFE, MAE, final%}. Every signal stores full evidence + contradictions + families.

## 9. Post-mortem analytics (required special capabilities)
- **False Signal Autopsy**: resolved signals with adverse outcomes get analysis bullets (never-developed momentum, misread distribution, gave-back-gains) + dominant driver families
- **Missed Opportunity Analysis**: tokens +25%/1h without prior signal → logged with score at the time (detection-gap learning)
- **Pre-Pump Replay**: historical pumps (≥ threshold in window) with pre-pump features (volumeZ, RSI, BBW percentile) from real candles

## 10. ML (SECTION 14) — engines/ml.ts
Logistic regression (class-weighted, L2, 300 epochs) on real 1h candle features at time t: volumeZ(48), RSI, BBW percentile, EMA20 distance, 6-candle momentum, volume ratio, range position.
Targets: P(+10% within 6 candles) · P(+20% within 24) · P(−20% within 24).
Validation: time-ordered 75/25 split (no shuffle → no leakage), reported precision/recall/F1/AUC(rank)/Brier. Trains only when ≥250 real samples per target; feature importance = |weights|.

## 11. Backtesting (SECTION 15) — engines/trading.ts
Entry: volumeZ ≥ param AND close > N-candle high × (1+x%). Exit: TP/SL/time. Costs: fee+slippage bps applied on both legs. Metrics: trades, win rate, profit factor, expectancy, max drawdown (equity curve), Sharpe (per-trade, annualized by √N), avg MFE/MAE. Runs on real GeckoTerminal OHLCV (cache-first).

## 12. Paper Trading
Executions at live prices with constant-product slippage estimate from pool liquidity + AMM fee 30 bps (CEX 10 bps + 2 bps slippage). Positions mark-to-market every scanner health cycle; highest/lowest tracked for MFE/MAE.
