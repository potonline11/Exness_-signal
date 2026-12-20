export type LunaTrendState = 'STRONG_UPTREND' | 'STRONG_DOWNTREND' | 'SIDEWAYS';

export type LunaSignalDirection = 'BUY' | 'NONE';

export interface LunaCandle {
  time: number; // epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LunaTickerQuote {
  symbol: string;
  last: number;
  highestBid: number;
  lowestAsk: number;
  high24h: number;
  low24h: number;
  percentChange: number;
  baseVolume: number;
  quoteVolume: number;
  source: string;
  updatedAt: number;
}

export interface LunaIndicatorSeries {
  ema20: Array<number | null>;
  ema50: Array<number | null>;
  ema200: Array<number | null>;
  rsi14: Array<number | null>;
  volSma20: Array<number | null>;
}

export interface LunaTradePlan {
  entry: number; // Current LUNA/THB price
  tp: number; // Entry * 1.25 (+25% Single Take Profit)
  tpDiff: number;
  tpPct: number; // 25
}

export interface LunaFilterCheck {
  key: 'priceAboveEma200' | 'bullishEmaAlign' | 'rsiMomentum' | 'volumeSurge';
  title: string;
  passed: boolean;
  tone: 'emerald' | 'rose' | 'amber' | 'slate';
  summary: string;
  detail: string;
}

export interface LunaEvaluation {
  ready: boolean;
  barsCount: number;
  evaluatedBarTime: number;
  lastPrice: number;
  change4H: number;
  change4HPct: number;
  // Core 4H Indicators
  ema20: number;
  ema50: number;
  ema200: number;
  distanceFromEma200Pct: number;
  isBelowEma200: boolean;
  rsiPrev: number;
  rsiCurr: number;
  currentVolume: number;
  volumeSma20: number;
  volumeRatio: number;
  // Strict Major Trend Classification (Spot Buy-Only)
  trendState: LunaTrendState;
  trendLabel: string;
  trendShortLabel: string;
  // Strict 4-Condition Buy Breakdown
  priceAboveEma200Passed: boolean; // Price >= +1.5% above EMA 200
  bullishEmaAlignPassed: boolean; // EMA 20 > EMA 50 > EMA 200
  rsiMomentumPassed: boolean; // RSI (14) > 55
  volumeSurgePassed: boolean; // Volume > 1.2x SMA 20
  allBuyConditionsMet: boolean;
  // Signal & 24H Anti-Spam Cooldown (auto-resets if price drops below EMA 200)
  signal: LunaSignalDirection;
  autoAlertReady: boolean; // Strictly true ONLY when all 4 conditions pass AND cooldown inactive
  signalHeadline: string;
  signalReason: string;
  cooldownActive: boolean;
  cooldownRemainingMs: number;
  // Spot Buy-Only Single TP (+25%, No SL)
  tradePlan: LunaTradePlan;
  filters: {
    priceAboveEma200: LunaFilterCheck;
    bullishEmaAlign: LunaFilterCheck;
    rsiMomentum: LunaFilterCheck;
    volumeSurge: LunaFilterCheck;
  };
  series: LunaIndicatorSeries;
}

export interface LunaLogEntry {
  id: string;
  timestamp: string;
  thailandTime: string;
  type: 'BUY' | 'TEST_BUY';
  price: number;
  trendLabel: string;
  rsiCurr: number;
  volumeRatio: number;
  tp: number;
  telegramSent: boolean;
  telegramStatus: string;
  reason: string;
}
