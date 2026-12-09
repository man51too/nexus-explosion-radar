// NEXUS EXPLOSION RADAR — Global Configuration
// All thresholds documented in SCORING_METHODOLOGY.md

export const NEXUS = {
  appName: 'NEXUS EXPLOSION RADAR',
  version: '3.1.0',

  // ---- Scoring weights v1 (kept for reference/backtest comparability) ----
  weights: {
    whale: 0.2,
    liquidity: 0.2,
    volume: 0.15,
    accumulation: 0.15,
    structure: 0.1,
    marketQuality: 0.1,
    catalyst: 0.05,
    relativeStrength: 0.05,
  },

  // ---- NEXUS 2.0 weights (SECTION 10 directive) ----
  weightsV2: {
    smartMoney: 0.2,
    whale: 0.15,
    liquidity: 0.15,
    volumeBuyer: 0.15,
    capitalFlow: 0.1,
    structure: 0.1,
    quality: 0.1,
    catalyst: 0.05,
    relativeStrength: 0.05,
  },

  // ---- 2.0 stage gates (SECTION 18) ----
  stages: {
    watch: { minScore: 50, minFamilies: 1 },
    earlyWarning: { minScore: 65, minFamilies: 2 },
    developing: { minPriceChangePct: 5, minScore: 60 },
    confirmed: { minScore: 80, minFamilies: 3, minLiquidityUsd: 15000 },
    invalidation: { maxAdversePct: -15, manipulationBlock: 80 },
  },

  // ---- Signal thresholds (SECTION 13, tunable via backtest) ----
  early: {
    minScore: 65,
    minFamilies: 2,
    maxRiskLevel: 'high', // critical blocks
    maxAgeHours: 24,
    ttlHours: 12,
  },
  confirmed: {
    minScore: 80,
    minFamilies: 3,
    requireStructureOrFlow: true,
    minLiquidityUsd: 15000,
    ttlHours: 24,
  },
  // WATCH tier (SECTION 18 stage 1): persisted observation-grade candidates.
  // Gates come from stages.watch (minScore 50 / minFamilies 1); cooldown = ttl × 2.
  watch: {
    ttlHours: 6,
  },

  // ---- Scanner cadence (ms) ----
  intervals: {
    tick: 30_000, // master tick
    tier1: 120_000, // broad discovery
    tier2: 300_000, // deep analysis rotation
    tier3: 120_000, // top opportunities re-scan
    cex: 60_000, // binance tickers
    derivatives: 120_000, // okx funding/OI/liquidations rotation
    news: 600_000, // rss
    ml: 1_800_000, // model retrain
    signals: 120_000, // signal lifecycle
    prune: 900_000, // retention
    health: 60_000, // source health + heartbeat
    paper: 60_000, // mark to market
    // ===== NEXUS 2.0 cycles =====
    prepump: 300_000, // pre-pump patterns + magnet + squeeze + manipulation + buyer growth
    consensus: 600_000, // smart money consensus + wallet performance refresh
    regime: 600_000, // market regime + sector rotation
    forecast: 600_000, // probabilistic forecasts + outcome evaluation
    replay: 1_800_000, // historical replay + missed opportunities
    alerts: 120_000, // alert dedup/cooldown + stage transitions
  },

  // ---- Discovery scope ----
  discovery: {
    searchQueries: [
      { chain: 'solana', q: 'SOL' },
      { chain: 'ethereum', q: 'WETH' },
      { chain: 'ethereum', q: 'USDC' },
      { chain: 'bsc', q: 'WBNB' },
      { chain: 'base', q: 'WETH' },
      { chain: 'arbitrum', q: 'WETH' },
      { chain: 'polygon', q: 'WPOL' },
      { chain: 'avalanche', q: 'WAVAX' },
      { chain: 'sui', q: 'SUI' },
    ],
    gtNetworks: ['eth', 'solana', 'bsc', 'base', 'arbitrum', 'polygon', 'avax', 'sui', 'optimistic', 'ton'],
    maxTokens: 60000, // GLOBAL EXPANSION: universe cap (metadata rows are cheap; actives bounded by scanning)
    activeScanCap: 2500, // max assets in active DEX scan rotation (external/CG assets are NOT counted — they are served by the markets rotation)
    snapshotTopN: 2400, // NEXUS 3.1: snapshot the whole actively-monitored set (top-2000 + DEX actives)
    snapshotIntervalMs: 600_000, // NEXUS 3.1: dedicated 10-min snapshot cadence (was: every tier1 cycle for top 700)
    tier3Top: 36,
    tier2PerCycle: 24, // NEXUS 3.1: deep-analysis throughput (was 12) — top-500 majors + high-liquidity DEX
    tier2RescanHours: 6, // skip recently deep-scanned assets
    minLiquidityUsd: 3000,
  },

  // ---- NEXUS 3.1: signal/scoring scale (user directive: ALL active assets scored) ----
  signals: {
    maxScoredPerCycle: 6000, // every active asset with market data gets engine scores
  },

  // ---- GLOBAL EXPANSION (v3) cadence ----
  expansion: {
    globalDiscovery: 150_000, // CG markets rotation + registry maintenance
    assetTiers: 600_000, // tier + support level recompute
    freshness: 120_000, // freshness states + chain health
    dispatcher: 30_000, // adaptive per-asset scan dispatcher
    ruleScanner: 120_000, // user-defined scanner rules
    alertDelivery: 60_000, // channel delivery attempts
    cexMarketRefresh: 120_000, // Market-row ticker refresh
  },

  // ---- Whale detection ----
  // Tuned 2026-12-03: 3 pairs/150 blocks left the WHALE_FLOW evidence family starved
  // (10 events total → consensus engine never bootstrapped → SMART_MONEY weight always
  // null → composite scores compressed below signal thresholds).
  // 10 pairs/cycle × 120s cadence = full top-60 rotation in ~12 min; lookback 900
  // blocks covers the rotation gap on every supported chain (ETH 3h, BSC 45m, L2s 30m).
  // Idempotent upserts (txHash+side) absorb the intentional overlap. Public RPC
  // endpoints rotate per call and token0()/decimals() are cached — measured load stays
  // well inside publicnode free-tier limits.
  whale: {
    minUsd: 10_000,
    evmPairsPerCycle: 10,
    blockRangeMax: 900,
    lookbackBlocks: 900,
  },

  // ---- Token risk ----
  risk: {
    criticalThreshold: 75,
    highThreshold: 55,
    mediumThreshold: 35,
  },

  // ---- Data quality labels ----
  staleAfterMin: 20,
  veryStaleAfterMin: 120,

  // ---- Retention ----
  retention: {
    tokenSnapshotsHours: 72,
    liquidationHours: 96,
    orderbookHours: 48,
    systemEventsHours: 48,
    anomalyHours: 96,
    whaleHours: 168,
  },

  // ---- Paper trading ----
  paper: {
    defaultInitialUsd: 10_000,
    dexFeeBps: 30,
    cexFeeBps: 10,
    maxSlippageBps: 300,
  },

  // ---- CEX ----
  cex: {
    binanceQuoteAssets: ['USDT', 'USDC', 'FDUSD'],
    // NEXUS 3.1: expanded derivatives coverage — 45 majors rotated 6 per cycle
    topSymbols: ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'TON', 'TRX', 'DOT', 'NEAR', 'APT', 'SUI', 'LTC', 'BCH', 'UNI', 'AAVE', 'PEPE', 'WIF', 'ARB', 'OP',
      'ATOM', 'FIL', 'INJ', 'TIA', 'SEI', 'RUNE', 'HBAR', 'IMX', 'STX', 'ALGO', 'FET', 'GRT', 'LDO', 'CRV', 'SAND', 'MANA', 'AXS', 'GALA', 'WLD', 'JUP', 'PYTH', 'ENA', 'ORDI'],
    orderbookSymbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'],
    okxSymbolsPerCycle: 6,
    binanceMinQuoteVolumeUsd: 250_000, // NEXUS 3.1: was 2M — captures ~3x more live CEX tickers
  },

  // ---- ML ----
  ml: {
    minTrainSamples: 250,
    candleTracks: [
      { target: 'PUMP_10_6H', horizonCandles: 6, threshold: 10, direction: 'up' },
      { target: 'PUMP_20_24H', horizonCandles: 24, threshold: 20, direction: 'up' },
      { target: 'DUMP_20_24H', horizonCandles: 24, threshold: -20, direction: 'down' },
    ],
    candleUniverse: 120,
    candlesPerPool: 168,
    trainTestSplit: 0.75,
  },
} as const

export type RiskLevel = 'critical' | 'high' | 'medium' | 'low'

export const EVM_CHAIN_IDS: Record<string, number> = {
  ethereum: 1,
  bsc: 56,
  base: 8453,
  arbitrum: 42161,
  polygon: 137,
  avalanche: 43114,
  optimism: 10,
}

export const CHAIN_LABELS: Record<string, string> = {
  ethereum: 'Ethereum', solana: 'Solana', bsc: 'BNB Chain', base: 'Base',
  arbitrum: 'Arbitrum', polygon: 'Polygon', avalanche: 'Avalanche',
  optimism: 'Optimism', sui: 'Sui', aptos: 'Aptos', ton: 'TON',
  tron: 'Tron', blast: 'Blast', linea: 'Linea', zksync: 'zkSync',
  era: 'zkSync', hyperliquid: 'Hyperliquid', sei: 'Sei', movement: 'Movement',
  berachain: 'Berachain', abstract: 'Abstract', gravity: 'Gravity',
}

export function canonicalChain(raw: string): string {
  const m: Record<string, string> = {
    eth: 'ethereum', ethereum: 'ethereum', solana: 'solana', bsc: 'bsc',
    base: 'base', arbitrum: 'arbitrum', polygon: 'polygon',
    polygon_zkevm: 'polygon', avalanche: 'avalanche', avax: 'avalanche',
    optimism: 'optimism', optimistic: 'optimism', sui: 'sui', aptos: 'aptos',
    ton: 'ton', tron: 'tron', blast: 'blast', linea: 'linea',
    zksync: 'zksync', era: 'zksync', hyperliquid: 'hyperliquid', sei: 'sei',
    movement: 'movement', berachain: 'berachain', abstract: 'abstract',
    abstract_chain: 'abstract', gravity: 'gravity', celo: 'celo',
    cronos: 'cronos', fantom: 'fantom', kava: 'kava', metis: 'metis',
    mint: 'mint', mode: 'mode', scroll: 'scroll', taiko: 'taiko',
    unichain: 'unichain', worldchain: 'worldchain',
  }
  return m[raw?.toLowerCase()] || raw?.toLowerCase() || 'unknown'
}
