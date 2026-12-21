export type Dr80Status = 'WAIT' | 'BUY' | 'HOLDING' | 'TP_HIT' | 'ERROR';

export type Dr80EventType = 'NONE' | 'BUY' | 'TP_HIT';

export type Dr80LogEventType = 'BUY' | 'TP_HIT' | 'TEST';

export interface Dr80ActivePosition {
  symbol: string;
  drSymbol: string;
  ticker: string;
  entryPriceThb: number;
  entryPriceUsd: number;
  tpThb: number;
  tpUsd: number;
  tpPct: number;
  openedAt: string;
}

export interface Dr80TradePlan {
  entryThb: number;
  tpThb: number;
  entryUsd: number;
  tpUsd: number;
  tpPct: number;
}

export interface Dr80Indicators {
  ema50_1D: number | null;
  ema200_1D: number | null;
  adx1D: number | null;
  plusDi1D: number | null;
  minusDi1D: number | null;
  rsi4H: number | null;
  prevRsi4H: number | null;
  last4HClose: number;
  prev4HClose: number;
}

export interface Dr80Filters {
  nightSession: boolean;
  majorTrend1D: boolean;
  adxStrength: boolean;
  rsiPullback4H: boolean;
  bullishBounce4H: boolean;
  entryTrigger4H: boolean;
}

export interface Dr80ScoreBreakdown {
  trendStrengthScore: number; // 0 - 35 (ADX 1D)
  upsideRoomScore: number; // 0 - 35 (4H RSI closest to 40-45)
  momentumScore: number; // 0 - 30 (% above EMA 50 & EMA 200)
  distEma50Pct: number | null;
  distEma200Pct: number | null;
}

export interface Dr80MyPosition {
  costBasisThb: number;
  tpThb: number;
  tpPct: number;
  pnlPct: number;
  distanceToTpPct: number;
  progressPct: number;
  tpReached: boolean;
}

export interface Dr80StockScanResult {
  symbol: string;
  drSymbol: string;
  ticker: string;
  name: string;
  ok: boolean;
  error?: string;
  drPriceThb: number;
  drChangePct: number;
  parentPriceUsd: number;
  parentChangePct: number;
  indicators: Dr80Indicators;
  filters: Dr80Filters;
  opportunityScore: number;
  scoreBreakdown: Dr80ScoreBreakdown;
  opportunityRank: number;
  isTopPick: boolean;
  isWatchlistTop?: boolean;
  buyQualified: boolean;
  status: Dr80Status;
  event: Dr80EventType;
  eventMessage: string;
  pnlPct: number;
  myPosition?: Dr80MyPosition | null;
  tradePlan: Dr80TradePlan;
  activePosition: Dr80ActivePosition | null;
}

export interface Dr80SessionInfo {
  isNightSession: boolean;
  window: string;
  thailandDateKey: string;
  thailandTimeText: string;
  thailandDayName: string;
}

export interface Dr80ScanResponse {
  success: boolean;
  status: string;
  strategy: string;
  topPickSymbol?: string | null;
  buyCandidatesCount?: number;
  session: Dr80SessionInfo;
  usdThb: {
    rate: number;
    source: string;
    updatedAt: number;
  };
  stocks: Dr80StockScanResult[];
  checkedAt: string;
}

export interface Dr80EventLogEntry {
  id: string;
  timestamp: string;
  thailandTime: string;
  symbol: string;
  ticker: string;
  event: Dr80LogEventType;
  drPriceThb: number;
  parentPriceUsd: number;
  pnlPct: number;
  telegramSent: boolean;
  telegramStatus: string;
  message: string;
}
