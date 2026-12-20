export type LunaTrendState = 'STRONG_UPTREND' | 'STRONG_DOWNTREND' | 'SIDEWAYS';

export type LunaSignalDirection = 'BUY' | 'SELL' | 'NONE';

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
  atr14: Array<number | null>;
  volSma20: Array<number | null>;
}

export interface LunaTradePlan {
  entry: number;
  tp1: number; // Entry + 1.5 * ATR14
  tp2: number; // Entry + 3.0 * ATR14
  sl: number; // Entry - 1.5 * ATR14
  atr14: number;
  tp1Pct: number;
  tp2Pct: number;
  slPct: number;
}

export interface LunaFilterCheck {
  key: 'majorTrend' | 'buyTrigger' | 'volumeConfirm' | 'sellTrigger';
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
  ema20Prev: number;
  ema50: number;
  ema50Prev: number;
  ema200: number;
  distanceFromEma200Pct: number;
  rsiPrev: number;
  rsiCurr: number;
  atr14: number;
  currentVolume: number;
  volumeSma20: number;
  volumeRatio: number;
  // Strict Major Trend Classification
  trendState: LunaTrendState;
  trendLabel: string;
  trendShortLabel: string;
  // Trigger breakdown
  ema20CrossUpEma50: boolean;
  rsiDipBounce: boolean;
  volumeAboveAvg: boolean;
  rsiOverboughtSell: boolean;
  ema50BreakdownSell: boolean;
  // Signal & Anti-duplicate status
  signal: LunaSignalDirection;
  signalHeadline: string;
  signalReason: string;
  alertKey: string;
  duplicateBlocked: boolean;
  // ATR(14) Trade Plan
  tradePlan: LunaTradePlan;
  filters: {
    majorTrend: LunaFilterCheck;
    buyTrigger: LunaFilterCheck;
    volumeConfirm: LunaFilterCheck;
    sellTrigger: LunaFilterCheck;
  };
  series: LunaIndicatorSeries;
}

export interface LunaLogEntry {
  id: string;
  timestamp: string;
  thailandTime: string;
  type: 'BUY' | 'SELL' | 'TEST_BUY' | 'TEST_SELL';
  price: number;
  trendLabel: string;
  rsiCurr: number;
  volumeRatio: number;
  tp1: number;
  tp2: number;
  sl: number;
  telegramSent: boolean;
  telegramStatus: string;
  reason: string;
}
