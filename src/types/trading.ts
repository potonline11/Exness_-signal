export type SignalDirection = 'STRONG_MACRO_BUY' | 'MACRO_SELL' | 'NONE';

export interface Candle {
  time: number; // epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  usdThb?: number; // Historical USD/THB aligned to this bar
}

export interface UsdThbQuote {
  rate: number;
  source: string;
  updatedAt: number;
}

export interface XauSpotQuote {
  bid: number;
  ask: number;
  price: number;
  change1h: number;
  change1hPct: number;
  source: string;
  timestamp: number;
}

export interface MeGoldSettings {
  multiplier: number; // Default 0.4901 (ME GOLD 99.99%: 15.244g / 31.1035g)
  primeStartMinutes: number; // Default 9*60 + 30 = 570 (09:30 Asia/Bangkok)
  primeEndMinutes: number; // Default 23*60 + 30 = 1410 (23:30 Asia/Bangkok)
  emaFastPeriod: number; // Default 50
  emaSlowPeriod: number; // Default 200
  rsiPeriod: number; // Default 14
  rsiBuyMax: number; // Default 40 (4H RSI pullback threshold)
  rsiSellMin1D: number; // Default 78 (1D Overbought Macro Sell threshold)
  bbPeriod: number; // Default 20
  bbStdDev: number; // Default 2
  cooldownHours: number; // Default 24 (24H cooldown for Buy and Sell independently)
  autoScanEnabled: boolean;
  autoTelegramEnabled: boolean;
  autoMorningReportEnabled: boolean;
  soundEnabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  telegramChatIdDr?: string;
}

export interface BollingerPoint {
  upper: number | null;
  middle: number | null;
  lower: number | null;
}

export interface IndicatorSeries {
  ema50: Array<number | null>;
  ema200: Array<number | null>;
  rsi: Array<number | null>;
  bb: BollingerPoint[];
}

export interface FilterCheckResult {
  key: 'primeTime' | 'macroTrend1D' | 'rsiHook4H' | 'pullbackCooldown4H' | 'overbought1D';
  title: string;
  passed: boolean;
  directionTag?: 'STRONG_MACRO_BUY' | 'MACRO_SELL' | 'NONE';
  summary: string;
  detail: string;
}

export interface MeGoldTradePlan {
  tp1Baht: number; // Current Price + 10%
  tp2Baht: number; // Current Price + 20%
  tp1DiffBaht: number; // +10% profit in THB
  tp2DiffBaht: number; // +20% profit in THB
}

export interface MeGoldEvaluation {
  ready: boolean;
  bars4HCount: number;
  bars1DCount: number;
  thailandDateKey: string; // YYYY-MM-DD in Asia/Bangkok (UTC+7)
  thailandTimeText: string; // HH:mm:ss
  thailandDayName: string;
  isWeekendClosed: boolean; // Sat all day, Sun all day, Mon before 09:30 Asia/Bangkok
  weekendReason: string;
  isMorningReportWindow: boolean; // 09:30 - 09:45 Asia/Bangkok (weekdays only)
  xauUsdPrice: number;
  usdThbRate: number;
  thaiGoldPrice: number; // XAUUSD * USD/THB * multiplier (99.99% THB)
  thaiGoldChange4H: number;
  thaiGoldChange4HPct: number;
  // 1D Macro Trend & Overbought Indicators (THB)
  ema50_1D: number;
  ema200_1D: number;
  rsiPrev1D: number;
  rsiCurr1D: number;
  bbUpper1D: number;
  isOverbought1D: boolean;
  rsiHookDown1D: boolean;
  breakUpperBB1D: boolean;
  // 4H Pullback Entry Indicators (THB)
  ema50_4H: number;
  ema200_4H: number;
  rsiPrev4H: number;
  rsiCurr4H: number;
  bbUpper4H: number;
  bbMiddle4H: number;
  bbLower4H: number;
  nearEma50_4H: boolean;
  nearLowerBB_4H: boolean;
  // Macro +10% / +20% Profit Targets (No Stop Loss)
  tradePlan: MeGoldTradePlan;
  cooldownActive: boolean;
  cooldownRemainingMs: number;
  sellCooldownActive: boolean;
  sellCooldownRemainingMs: number;
  filters: {
    primeTime: FilterCheckResult;
    macroTrend1D: FilterCheckResult;
    rsiHook4H: FilterCheckResult;
    pullbackCooldown4H: FilterCheckResult;
    overbought1D: FilterCheckResult;
  };
  allPassed: boolean;
  macroSellReady: boolean;
  signal: SignalDirection;
  evaluatedBarTime: number;
  evaluated1DBarTime: number;
  thaiCandles4H: Candle[];
  thaiCandles1D: Candle[];
  series4H: IndicatorSeries;
  series1D: IndicatorSeries;
}

export interface TradeLogEntry {
  id: string;
  timestamp: string;
  thailandTime: string;
  type: 'STRONG_MACRO_BUY' | 'MACRO_SELL' | 'MORNING_REPORT' | 'TEST';
  thaiGoldPrice: number;
  xauUsdPrice: number;
  usdThbRate: number;
  multiplier: number;
  ema50_1D: number;
  ema200_1D: number;
  ema50_4H: number;
  rsiPrev4H: number;
  rsiCurr4H: number;
  rsiPrev1D?: number;
  rsiCurr1D?: number;
  bbLower4H: number;
  bbUpper1D?: number;
  tp1Baht: number;
  tp2Baht: number;
  telegramSent: boolean;
  telegramStatus: string;
  note: string;
}

export interface TelegramEnvStatus {
  hasEnvBotToken: boolean;
  hasEnvChatId: boolean;
  configuredViaEnv: boolean;
  maskedChatId: string;
  hasEnvChatIdDr?: boolean;
  configuredDrViaEnv?: boolean;
  maskedChatIdDr?: string;
}
