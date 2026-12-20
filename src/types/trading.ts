export type SignalDirection = 'BUY' | 'SELL' | 'NONE';

export interface Candle {
  time: number; // epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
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
  multiplier: number; // Default 0.4742 (ME GOLD 96.5% Baht formula)
  primeStartMinutes: number; // Default 9*60 + 30 = 570 (09:30 UTC+7)
  primeEndMinutes: number; // Default 23*60 + 30 = 1410 (23:30 UTC+7)
  emaFastPeriod: number; // Default 50
  emaSlowPeriod: number; // Default 200
  rsiPeriod: number; // Default 14
  rsiBuyMax: number; // Default 38
  rsiSellMin: number; // Default 70
  bbPeriod: number; // Default 20
  bbStdDev: number; // Default 2
  cooldownHours: number; // Default 4
  autoScanEnabled: boolean;
  autoTelegramEnabled: boolean;
  autoMorningReportEnabled: boolean;
  soundEnabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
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
  key: 'primeTime' | 'majorTrend' | 'rsiHook' | 'bbCooldown';
  title: string;
  passed: boolean;
  directionTag?: 'BUY' | 'SELL' | 'NONE';
  summary: string;
  detail: string;
}

export interface MeGoldEvaluation {
  ready: boolean;
  barsCount: number;
  thailandDateKey: string; // YYYY-MM-DD in UTC+7
  thailandTimeText: string; // HH:mm:ss
  isMorningReportWindow: boolean; // 09:30 - 09:45 UTC+7
  xauUsdPrice: number;
  usdThbRate: number;
  thaiGoldPrice: number; // XAUUSD * USD/THB * multiplier
  ema50: number;
  ema200: number;
  rsiPrev: number;
  rsiCurr: number;
  bbUpper: number;
  bbMiddle: number;
  bbLower: number;
  cooldownActive: boolean;
  cooldownRemainingMs: number;
  filters: {
    primeTime: FilterCheckResult;
    majorTrend: FilterCheckResult;
    rsiHook: FilterCheckResult;
    bbCooldown: FilterCheckResult;
  };
  allPassed: boolean;
  signal: SignalDirection;
  evaluatedBarTime: number;
  series: IndicatorSeries;
}

export interface TradeLogEntry {
  id: string;
  timestamp: string;
  thailandTime: string;
  type: 'BUY' | 'SELL' | 'MORNING_REPORT' | 'TEST';
  thaiGoldPrice: number;
  xauUsdPrice: number;
  usdThbRate: number;
  multiplier: number;
  ema50: number;
  ema200: number;
  rsiPrev: number;
  rsiCurr: number;
  bbUpper: number;
  bbLower: number;
  telegramSent: boolean;
  telegramStatus: string;
  note: string;
}

export interface TelegramEnvStatus {
  hasEnvBotToken: boolean;
  hasEnvChatId: boolean;
  configuredViaEnv: boolean;
  maskedChatId: string;
}
