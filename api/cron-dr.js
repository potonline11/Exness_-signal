import {
  dispatchTelegramSend,
  fetchUsdThbRate,
  getEnvTelegramCredentials,
  getMergedRequestParams,
  getThailandTimeInfo,
  sanitizeErrorMessage,
  verifyCronSecret
} from './cron/scan.js';

export const DR80_UNIVERSE = [
  { symbol: 'AVGO80', drSymbol: 'AVGO80.BK', ticker: 'AVGO', name: 'Broadcom Inc.' },
  { symbol: 'NVDA80', drSymbol: 'NVDA80.BK', ticker: 'NVDA', name: 'NVIDIA Corp.' },
  { symbol: 'AAPL80', drSymbol: 'AAPL80.BK', ticker: 'AAPL', name: 'Apple Inc.' },
  { symbol: 'TSLA80', drSymbol: 'TSLA80.BK', ticker: 'TSLA', name: 'Tesla Inc.' },
  { symbol: 'AMZN80', drSymbol: 'AMZN80.BK', ticker: 'AMZN', name: 'Amazon.com Inc.' }
];

export const DR80_STRATEGY_CONFIG = {
  mode: 'SPOT_BUY_ONLY',
  nightStartHour: 19, // 19:00 Asia/Bangkok
  nightEndHour: 3, // 03:00 Asia/Bangkok
  emaFastPeriod: 50,
  emaSlowPeriod: 200,
  adxPeriod: 14,
  adxMin: 20, // Balanced Uptrend Filter: ADX (1D) >= 20
  rsiPeriod: 14,
  rsiMin: 40, // Balanced Uptrend Filter: 4H RSI 40 - 55
  rsiMax: 55,
  tpPct: 25.0 // Single Take Profit (+25.0%, adjustable between 20.0 - 30.0) · No Stop Loss
};

// Warm-instance Active Position store (prevents duplicate BUY alerts until trade closes)
/** @type {Record<string, any>} */
const serverActivePositions = {};

export function getEnvDrTelegramCredentials() {
  const { envBotToken, envChatId } = getEnvTelegramCredentials();
  const rawDrChatId = String(process.env.TELEGRAM_CHAT_ID_DR || '').trim();
  const envChatIdDr = rawDrChatId && rawDrChatId !== 'MY_TELEGRAM_CHAT_ID_DR' ? rawDrChatId : '';
  return {
    envBotToken,
    envChatIdDr,
    fallbackChatId: envChatId
  };
}

/**
 * Night Session Filter: 19:00 - 03:00 Asia/Bangkok (UTC+7).
 * @param {number} [nowMs]
 */
export function getDrNightSessionInfo(nowMs = Date.now()) {
  const th = getThailandTimeInfo(nowMs);
  const isNightSession =
    th.hour >= DR80_STRATEGY_CONFIG.nightStartHour ||
    th.hour < DR80_STRATEGY_CONFIG.nightEndHour ||
    (th.hour === DR80_STRATEGY_CONFIG.nightEndHour && th.minute === 0);

  return {
    ...th,
    isNightSession,
    windowLabel: '19:00 - 03:00 น. (Asia/Bangkok)'
  };
}

/**
 * Calculate EMA series seeded with SMA.
 * @param {number[]} closes
 * @param {number} period
 * @returns {(number | null)[]}
 */
export function computeEma(closes, period) {
  const out = new Array(closes.length).fill(null);
  if (closes.length < period || period < 1) return out;

  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += closes[i];
  let prev = sum / period;
  out[period - 1] = prev;

  const k = 2 / (period + 1);
  for (let i = period; i < closes.length; i += 1) {
    prev = closes[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/**
 * Calculate Wilder's RSI (14).
 * @param {number[]} closes
 * @param {number} [period=14]
 * @returns {(number | null)[]}
 */
export function computeRsi(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period || period < 1) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/**
 * Calculate Wilder's ADX (14) from OHLC candles.
 * @param {Array<{high: number, low: number, close: number}>} candles
 * @param {number} [period=14]
 * @returns {{ adx: number | null, plusDi: number | null, minusDi: number | null }}
 */
export function computeAdx(candles, period = 14) {
  const n = candles.length;
  if (n < period * 2 + 1) {
    return { adx: null, plusDi: null, minusDi: null };
  }

  const tr = new Array(n).fill(0);
  const plusDm = new Array(n).fill(0);
  const minusDm = new Array(n).fill(0);

  for (let i = 1; i < n; i += 1) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const highDiff = curr.high - prev.high;
    const lowDiff = prev.low - curr.low;

    tr[i] = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close)
    );
    plusDm[i] = highDiff > lowDiff && highDiff > 0 ? highDiff : 0;
    minusDm[i] = lowDiff > highDiff && lowDiff > 0 ? lowDiff : 0;
  }

  let trSmooth = 0;
  let plusDmSmooth = 0;
  let minusDmSmooth = 0;
  for (let i = 1; i <= period; i += 1) {
    trSmooth += tr[i];
    plusDmSmooth += plusDm[i];
    minusDmSmooth += minusDm[i];
  }

  const dxList = [];
  let lastPlusDi = 0;
  let lastMinusDi = 0;

  for (let i = period; i < n; i += 1) {
    if (i > period) {
      trSmooth = trSmooth - trSmooth / period + tr[i];
      plusDmSmooth = plusDmSmooth - plusDmSmooth / period + plusDm[i];
      minusDmSmooth = minusDmSmooth - minusDmSmooth / period + minusDm[i];
    }

    const plusDi = trSmooth > 0 ? (100 * plusDmSmooth) / trSmooth : 0;
    const minusDi = trSmooth > 0 ? (100 * minusDmSmooth) / trSmooth : 0;
    lastPlusDi = plusDi;
    lastMinusDi = minusDi;

    const diSum = plusDi + minusDi;
    const dx = diSum > 0 ? (100 * Math.abs(plusDi - minusDi)) / diSum : 0;
    dxList.push(dx);
  }

  if (dxList.length < period) {
    return { adx: null, plusDi: null, minusDi: null };
  }

  let adxSum = 0;
  for (let i = 0; i < period; i += 1) adxSum += dxList[i];
  let adx = adxSum / period;

  for (let i = period; i < dxList.length; i += 1) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }

  return {
    adx: Number(adx.toFixed(2)),
    plusDi: Number(lastPlusDi.toFixed(2)),
    minusDi: Number(lastMinusDi.toFixed(2))
  };
}

/**
 * Fetch Yahoo Finance OHLCV candles for a symbol.
 * @param {string} symbol
 * @param {'1d' | '1h'} interval
 * @param {'2y' | '3mo' | '5d'} range
 * @param {boolean} [aggregateTo4H=false]
 */
async function fetchYahooChart(symbol, interval, range, aggregateTo4H = false) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(6500)
  });

  if (!res.ok) {
    throw new Error(`Yahoo Finance ${symbol} (${interval}) HTTP ${res.status}`);
  }

  const data = await res.json().catch(() => null);
  const result = data?.chart?.result?.[0];
  if (!result) {
    throw new Error(`Yahoo Finance returned empty result for ${symbol}`);
  }

  const meta = result.meta || {};
  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const quote = result.indicators?.quote?.[0] || {};
  const rawBars = [];

  for (let i = 0; i < timestamps.length; i += 1) {
    const close = Number(quote.close?.[i]);
    const open = Number(quote.open?.[i] ?? close);
    const high = Number(quote.high?.[i] ?? close);
    const low = Number(quote.low?.[i] ?? close);
    const volume = Number(quote.volume?.[i] ?? 0);

    if (Number.isFinite(close) && close > 0 && Number.isFinite(open)) {
      rawBars.push({
        time: timestamps[i] * 1000,
        open,
        high: Math.max(Number.isFinite(high) ? high : close, open, close),
        low: Math.min(Number.isFinite(low) ? low : close, open, close),
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0
      });
    }
  }

  let bars = rawBars;
  if (aggregateTo4H && rawBars.length > 0) {
    const bucketMs = 4 * 60 * 60 * 1000;
    const map = new Map();
    for (const bar of rawBars) {
      const bucket = Math.floor(bar.time / bucketMs) * bucketMs;
      const existing = map.get(bucket);
      if (!existing) {
        map.set(bucket, { ...bar, time: bucket });
      } else {
        existing.high = Math.max(existing.high, bar.high);
        existing.low = Math.min(existing.low, bar.low);
        existing.close = bar.close;
        existing.volume += bar.volume;
      }
    }
    bars = Array.from(map.values()).sort((a, b) => a.time - b.time);
  }

  const regPrice = Number(meta.regularMarketPrice);
  const prevClose = Number(meta.chartPreviousClose ?? meta.previousClose);
  const latestClose = bars.length > 0 ? bars[bars.length - 1].close : 0;
  const livePrice = Number.isFinite(regPrice) && regPrice > 0 ? regPrice : latestClose;

  let changePct = 0;
  if (bars.length >= 2 && bars[bars.length - 2].close > 0) {
    changePct = ((livePrice - bars[bars.length - 2].close) / bars[bars.length - 2].close) * 100;
  } else if (Number.isFinite(prevClose) && prevClose > 0) {
    changePct = ((livePrice - prevClose) / prevClose) * 100;
  }

  return {
    symbol,
    livePrice: Number(livePrice.toFixed(4)),
    changePct: Number(changePct.toFixed(2)),
    currency: String(meta.currency || ''),
    bars
  };
}

/**
 * Calculate Spot Buy-Only Single Take Profit plan (default +25.0%, adjustable 20-30%, NO Stop Loss).
 * @param {number} entryThb
 * @param {number} entryUsd
 * @param {number} [tpPct=DR80_STRATEGY_CONFIG.tpPct]
 */
export function buildDrTradePlan(entryThb, entryUsd, tpPct = DR80_STRATEGY_CONFIG.tpPct) {
  const safeThb = Number.isFinite(entryThb) && entryThb > 0 ? entryThb : 0;
  const safeUsd = Number.isFinite(entryUsd) && entryUsd > 0 ? entryUsd : 0;
  const clampedTpPct = Number.isFinite(tpPct) ? Math.min(30, Math.max(20, tpPct)) : 25.0;
  const tpMultiplier = 1 + clampedTpPct / 100;

  return {
    entryThb: Number(safeThb.toFixed(2)),
    tpThb: Number((safeThb * tpMultiplier).toFixed(2)),
    entryUsd: Number(safeUsd.toFixed(2)),
    tpUsd: Number((safeUsd * tpMultiplier).toFixed(2)),
    tpPct: Number(clampedTpPct.toFixed(1))
  };
}

/**
 * Compute My Position Tracker metrics from user's THB cost basis and live DR price.
 * @param {number} costBasisThb
 * @param {number} currentDrPriceThb
 * @param {number} [tpPct=DR80_STRATEGY_CONFIG.tpPct]
 */
export function computeMyPositionMetrics(
  costBasisThb,
  currentDrPriceThb,
  tpPct = DR80_STRATEGY_CONFIG.tpPct
) {
  const cost = Number(costBasisThb);
  const price = Number(currentDrPriceThb);
  if (!Number.isFinite(cost) || cost <= 0) return null;

  const clampedTp = Number.isFinite(tpPct) ? Math.min(30, Math.max(20, tpPct)) : 25.0;
  const tpThb = Number((cost * (1 + clampedTp / 100)).toFixed(2));
  const pnlPct =
    Number.isFinite(price) && price > 0
      ? Number((((price - cost) / cost) * 100).toFixed(2))
      : 0;
  const distanceToTpPct =
    Number.isFinite(price) && price > 0
      ? Number(Math.max(0, ((tpThb - price) / price) * 100).toFixed(2))
      : clampedTp;
  const progressPct = Number(Math.min(100, Math.max(0, (pnlPct / clampedTp) * 100)).toFixed(1));

  return {
    costBasisThb: Number(cost.toFixed(2)),
    tpThb,
    tpPct: Number(clampedTp.toFixed(1)),
    pnlPct,
    distanceToTpPct,
    progressPct,
    tpReached: Number.isFinite(price) && price >= tpThb
  };
}

/**
 * Parse optional costBasisMap from request query/body (object or "NVDA80:22.5,AAPL80:10" string).
 * @param {any} raw
 * @returns {Record<string, number>}
 */
function parseCostBasisMap(raw) {
  /** @type {Record<string, number>} */
  const out = {};
  if (!raw) return out;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      try {
        return parseCostBasisMap(JSON.parse(trimmed));
      } catch {
        return out;
      }
    }
    for (const part of trimmed.split(',')) {
      const [sym, val] = part.split(':').map((s) => s.trim());
      const num = Number(val);
      if (sym && Number.isFinite(num) && num > 0) {
        out[sym.toUpperCase()] = Number(num.toFixed(4));
      }
    }
    return out;
  }

  if (typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      const num = Number(v);
      if (k && Number.isFinite(num) && num > 0) {
        out[String(k).toUpperCase()] = Number(num.toFixed(4));
      }
    }
  }
  return out;
}

/**
 * Compute Opportunity Score (0 - 100) from 3 pillars:
 *  1) Trend Strength (ADX 1D): up to 35 pts
 *  2) Upside Room to TP +25% (4H RSI closest to 40-45): up to 35 pts
 *  3) Bullish Momentum (% above EMA 50 & EMA 200 on 1D): up to 30 pts
 * @param {{
 *   parentPriceUsd: number,
 *   ema50_1D: number | null,
 *   ema200_1D: number | null,
 *   adx1D: number | null,
 *   rsi4H: number | null
 * }} params
 */
export function computeOpportunityScore({
  parentPriceUsd,
  ema50_1D,
  ema200_1D,
  adx1D,
  rsi4H
}) {
  // 1) Trend Strength (ADX 1D, max 35 pts)
  let trendStrengthScore = 0;
  if (adx1D !== null && Number.isFinite(adx1D)) {
    if (adx1D >= 20) {
      trendStrengthScore = 15 + Math.min(20, ((adx1D - 20) / 25) * 20);
    } else {
      trendStrengthScore = Math.max(0, (adx1D / 20) * 14);
    }
  }

  // 2) Upside Room (4H RSI closest to 40-45 gets max 35 pts)
  let upsideRoomScore = 0;
  if (rsi4H !== null && Number.isFinite(rsi4H)) {
    if (rsi4H >= 40 && rsi4H <= 45) {
      upsideRoomScore = 35;
    } else if (rsi4H > 45 && rsi4H <= 55) {
      upsideRoomScore = 35 - ((rsi4H - 45) / 10) * 11; // 35 -> 24
    } else if (rsi4H >= 32 && rsi4H < 40) {
      upsideRoomScore = 22 + ((rsi4H - 32) / 8) * 12; // 22 -> 34
    } else if (rsi4H > 55 && rsi4H <= 75) {
      upsideRoomScore = 23 - ((rsi4H - 55) / 20) * 17; // 23 -> 6
    } else if (rsi4H > 75) {
      upsideRoomScore = Math.max(0, 6 - ((rsi4H - 75) / 25) * 6);
    } else {
      upsideRoomScore = Math.max(4, (rsi4H / 32) * 22);
    }
  }

  // 3) Bullish Momentum (% above EMA 200 & EMA 50 on 1D, max 30 pts)
  const distEma200Pct =
    ema200_1D !== null && ema200_1D > 0
      ? Number((((parentPriceUsd - ema200_1D) / ema200_1D) * 100).toFixed(2))
      : null;
  const distEma50Pct =
    ema50_1D !== null && ema50_1D > 0
      ? Number((((parentPriceUsd - ema50_1D) / ema50_1D) * 100).toFixed(2))
      : null;

  let ema200Pts = 0;
  if (distEma200Pct !== null && distEma200Pct > 0) {
    ema200Pts = Math.min(18, 6 + (distEma200Pct / 15) * 12);
  }

  let ema50Pts = 0;
  if (distEma50Pct !== null) {
    if (distEma50Pct > 0) {
      ema50Pts = Math.min(12, 6 + (distEma50Pct / 10) * 6);
    } else if (distEma50Pct >= -5 && distEma200Pct !== null && distEma200Pct > 0) {
      ema50Pts = Math.max(2, 6 + distEma50Pct * 0.8);
    }
  }

  const momentumScore = ema200Pts + ema50Pts;
  const total = Math.round(
    Math.min(100, Math.max(0, trendStrengthScore + upsideRoomScore + momentumScore))
  );

  return {
    total,
    trendStrengthScore: Math.round(trendStrengthScore),
    upsideRoomScore: Math.round(upsideRoomScore),
    momentumScore: Math.round(momentumScore),
    distEma50Pct,
    distEma200Pct
  };
}

/**
 * Rank all 5 DR80 stocks by Opportunity Score and enforce "Top 1 Best Pick Only":
 * - If 1+ stocks qualify for BUY, ONLY the single highest-scoring BUY candidate remains BUY + isTopPick.
 *   All other BUY candidates are demoted to WAIT (event = 'NONE') so Cron sends ONLY 1 BUY alert.
 * - If 0 stocks qualify for BUY, NO stock receives isTopPick (remains false). Instead, the #1 highest-scoring
 *   stock receives isWatchlistTop = true ("👀 WATCHLIST #1") for UI/test comparison while staying silent in Cron.
 * @param {any[]} stocks
 */
export function rankAndSelectTopPick(stocks) {
  const cloned = stocks.map((s) => ({ ...s }));
  const okStocks = cloned.filter((s) => s.ok);

  const compareScore = (a, b) => {
    if (b.opportunityScore !== a.opportunityScore) {
      return b.opportunityScore - a.opportunityScore;
    }
    const adxDiff = (b.indicators?.adx1D ?? 0) - (a.indicators?.adx1D ?? 0);
    if (adxDiff !== 0) return adxDiff;
    const rsiDistA = Math.abs((a.indicators?.rsi4H ?? 50) - 42.5);
    const rsiDistB = Math.abs((b.indicators?.rsi4H ?? 50) - 42.5);
    return rsiDistA - rsiDistB;
  };

  // Assign overall opportunityRank (1..5)
  const sortedByScore = [...okStocks].sort(compareScore);
  sortedByScore.forEach((s, idx) => {
    s.opportunityRank = idx + 1;
    s.isTopPick = false;
    s.isWatchlistTop = false;
  });

  // Select Top 1 BUY Pick ONLY when 1+ stocks meet Balanced Uptrend BUY criteria
  const buyCandidates = okStocks.filter((s) => s.event === 'BUY');
  let topPickSymbol = null;

  if (buyCandidates.length > 0) {
    buyCandidates.sort(compareScore);
    const winner = buyCandidates[0];
    winner.isTopPick = true;
    winner.isWatchlistTop = false;
    topPickSymbol = winner.symbol;

    if (buyCandidates.length > 1) {
      winner.eventMessage = `🏆 TOP 1 PICK (Score ${winner.opportunityScore}%) — คัดเด่นสุดจาก ${buyCandidates.length} หุ้นที่ผ่านเกณฑ์ซื้อ`;
    } else {
      winner.eventMessage = `🏆 TOP 1 PICK (Score ${winner.opportunityScore}%) — ผ่านครบทุกเงื่อนไข Balanced Uptrend`;
    }

    // Demote runner-up BUY candidates so ONLY Top 1 Pick fires BUY & Telegram
    for (let i = 1; i < buyCandidates.length; i += 1) {
      const runnerUp = buyCandidates[i];
      runnerUp.status = 'WAIT';
      runnerUp.event = 'NONE';
      runnerUp.activePosition = null;
      runnerUp.isTopPick = false;
      runnerUp.isWatchlistTop = false;
      runnerUp.eventMessage = `ผ่านเกณฑ์ซื้อ (Score ${runnerUp.opportunityScore}% · อันดับ #${runnerUp.opportunityRank}) — คัดส่งเฉพาะ Top 1 Pick (${winner.symbol})`;
    }
  } else if (sortedByScore.length > 0) {
    // No BUY signal active: label #1 highest-scoring stock as WATCHLIST #1 (never TOP PICK)
    sortedByScore[0].isWatchlistTop = true;
    topPickSymbol = null;
  }

  // Return stocks sorted with Top BUY Pick first, then Watchlist #1, then descending Opportunity Score
  const rankedStocks = [...cloned].sort((a, b) => {
    if (a.isTopPick && !b.isTopPick) return -1;
    if (!a.isTopPick && b.isTopPick) return 1;
    if (a.isWatchlistTop && !b.isWatchlistTop) return -1;
    if (!a.isWatchlistTop && b.isWatchlistTop) return 1;
    if (a.ok && !b.ok) return -1;
    if (!a.ok && b.ok) return 1;
    return compareScore(a, b);
  });

  return { stocks: rankedStocks, topPickSymbol, buyCandidatesCount: buyCandidates.length };
}

/**
 * Evaluate a single DR80 instrument against the Balanced Uptrend Filter (Spot Buy-Only, Single TP +25%, No SL)
 * and compute its Opportunity Score (0-100).
 * @param {{
 *   item: { symbol: string, drSymbol: string, ticker: string, name: string },
 *   drPriceThb: number,
 *   drChangePct: number,
 *   parentPriceUsd: number,
 *   parentChangePct: number,
 *   bars1D: Array<{ time: number, open: number, high: number, low: number, close: number, volume: number }>,
 *   bars4H: Array<{ time: number, open: number, high: number, low: number, close: number, volume: number }>,
 *   isNightSession: boolean,
 *   activePosition: any | null,
 *   usdThbRate: number
 * }} params
 */
export function evaluateDrStock({
  item,
  drPriceThb,
  drChangePct,
  parentPriceUsd,
  parentChangePct,
  bars1D,
  bars4H,
  isNightSession,
  activePosition,
  costBasisThb = null,
  usdThbRate
}) {
  const closes1D = bars1D.map((b) => b.close);
  const closes4H = bars4H.map((b) => b.close);

  const ema50Arr = computeEma(closes1D, DR80_STRATEGY_CONFIG.emaFastPeriod);
  const ema200Arr = computeEma(closes1D, DR80_STRATEGY_CONFIG.emaSlowPeriod);
  const adxResult = computeAdx(bars1D, DR80_STRATEGY_CONFIG.adxPeriod);
  const rsi4HArr = computeRsi(closes4H, DR80_STRATEGY_CONFIG.rsiPeriod);

  const n1D = bars1D.length;
  const n4H = bars4H.length;

  const ema50_1D = n1D > 0 ? ema50Arr[n1D - 1] : null;
  const ema200_1D = n1D > 0 ? ema200Arr[n1D - 1] : null;
  const adx1D = adxResult.adx;
  const rsi4H = n4H > 0 ? rsi4HArr[n4H - 1] : null;
  const prevRsi4H = n4H > 1 ? rsi4HArr[n4H - 2] : null;

  const last4HClose = n4H > 0 ? bars4H[n4H - 1].close : parentPriceUsd;
  const prev4HClose = n4H > 1 ? bars4H[n4H - 2].close : last4HClose;

  // Balanced Uptrend Filter Checks
  // 1) Major Trend (1D): Parent price > EMA 200
  const majorTrendPassed = ema200_1D !== null && parentPriceUsd > ema200_1D;
  // 2) Trend Strength (1D): ADX >= 20
  const adxPassed = adx1D !== null && adx1D >= DR80_STRATEGY_CONFIG.adxMin;
  // 3) Entry Trigger (4H Pullback): RSI 40 - 55 AND latest close > prev close
  const rsiInZone =
    rsi4H !== null &&
    rsi4H >= DR80_STRATEGY_CONFIG.rsiMin &&
    rsi4H <= DR80_STRATEGY_CONFIG.rsiMax;
  const bullishBounce4H = n4H >= 2 && last4HClose > prev4HClose;
  const entryTriggerPassed = rsiInZone && bullishBounce4H;

  const strictBuyMatched =
    isNightSession && majorTrendPassed && adxPassed && entryTriggerPassed;

  // Compute Opportunity Score (0 - 100) for all 5 stocks
  const score = computeOpportunityScore({
    parentPriceUsd,
    ema50_1D,
    ema200_1D,
    adx1D,
    rsi4H
  });

  // Evaluate Active Position & Events (Spot Buy-Only, Single TP +25%, No SL, Anti-Spam)
  let status = 'WAIT';
  let event = 'NONE';
  let eventMessage = 'รอครบเงื่อนไข Balanced Uptrend (Spot Buy-Only)';
  let nextPosition = activePosition ? { ...activePosition } : null;

  const referencePriceUsd = parentPriceUsd;
  const referencePriceThb =
    drPriceThb > 0 ? drPriceThb : Number((parentPriceUsd * usdThbRate * 0.01).toFixed(2));
  const targetTpPct = Number(nextPosition?.tpPct || DR80_STRATEGY_CONFIG.tpPct);

  let pnlPct = 0;

  if (nextPosition && nextPosition.entryPriceUsd > 0) {
    pnlPct = Number(
      (((referencePriceUsd - nextPosition.entryPriceUsd) / nextPosition.entryPriceUsd) * 100).toFixed(2)
    );

    if (pnlPct >= targetTpPct) {
      status = 'TP_HIT';
      event = 'TP_HIT';
      eventMessage = `ราคาชนเป้าหมายทำกำไร TP (+${targetTpPct.toFixed(1)}%) — ปิดทำกำไรรอบใหญ่ทั้งหมด`;
      nextPosition = null;
    } else {
      status = 'HOLDING';
      event = 'NONE';
      eventMessage = `ถือสถานะ Spot รอเป้าหมายเดียว TP (+${targetTpPct.toFixed(1)}%)`;
    }
  } else if (strictBuyMatched) {
    status = 'BUY';
    event = 'BUY';
    eventMessage = `ผ่านเกณฑ์เข้าซื้อ Spot Buy-Only (Score ${score.total}% · ADX ${adx1D} · 4H RSI ${rsi4H?.toFixed(1)} กลับตัวขึ้น)`;
    const plan = buildDrTradePlan(referencePriceThb, referencePriceUsd, DR80_STRATEGY_CONFIG.tpPct);
    nextPosition = {
      symbol: item.symbol,
      drSymbol: item.drSymbol,
      ticker: item.ticker,
      entryPriceThb: plan.entryThb,
      entryPriceUsd: plan.entryUsd,
      tpThb: plan.tpThb,
      tpUsd: plan.tpUsd,
      tpPct: plan.tpPct,
      openedAt: new Date().toISOString()
    };
  } else {
    status = 'WAIT';
    event = 'NONE';
    if (!isNightSession) {
      eventMessage = 'นอกช่วง Night Session (19:00 - 03:00 น.) — โหมดเงียบ';
    } else if (!majorTrendPassed) {
      eventMessage = 'ยังไม่ผ่าน Major Trend 1D (ราคาหุ้นแม่ต้องยืนเหนือ EMA 200)';
    } else if (!adxPassed) {
      eventMessage = `ADX 1D อยู่ที่ ${adx1D ?? '--'} (ต่ำกว่าเกณฑ์ ≥ 20 ตลาดยังไม่มีแรงเทรนด์)`;
    } else if (!rsiInZone) {
      eventMessage = `4H RSI อยู่ที่ ${rsi4H !== null ? rsi4H.toFixed(1) : '--'} (รอย่อเข้ากรอบ 40 - 55)`;
    } else {
      eventMessage = '4H RSI อยู่ในกรอบ 40 - 55 แล้ว รอแท่ง 4H ปิดสูงกว่าแท่งก่อนหน้า';
    }
  }

  const resolvedCostBasisThb =
    Number.isFinite(Number(costBasisThb)) && Number(costBasisThb) > 0
      ? Number(costBasisThb)
      : nextPosition?.entryPriceThb ?? activePosition?.entryPriceThb ?? null;

  const myPosition = resolvedCostBasisThb
    ? computeMyPositionMetrics(resolvedCostBasisThb, referencePriceThb, targetTpPct)
    : null;

  const displayEntryThb =
    myPosition?.costBasisThb ??
    nextPosition?.entryPriceThb ??
    activePosition?.entryPriceThb ??
    referencePriceThb;
  const displayEntryUsd =
    nextPosition?.entryPriceUsd ?? activePosition?.entryPriceUsd ?? referencePriceUsd;
  const tradePlan = buildDrTradePlan(displayEntryThb, displayEntryUsd, targetTpPct);

  return {
    symbol: item.symbol,
    drSymbol: item.drSymbol,
    ticker: item.ticker,
    name: item.name,
    ok: true,
    drPriceThb: Number(referencePriceThb.toFixed(2)),
    drChangePct,
    parentPriceUsd: Number(parentPriceUsd.toFixed(2)),
    parentChangePct,
    indicators: {
      ema50_1D: ema50_1D !== null ? Number(ema50_1D.toFixed(2)) : null,
      ema200_1D: ema200_1D !== null ? Number(ema200_1D.toFixed(2)) : null,
      adx1D,
      plusDi1D: adxResult.plusDi,
      minusDi1D: adxResult.minusDi,
      rsi4H: rsi4H !== null ? Number(rsi4H.toFixed(2)) : null,
      prevRsi4H: prevRsi4H !== null ? Number(prevRsi4H.toFixed(2)) : null,
      last4HClose: Number(last4HClose.toFixed(2)),
      prev4HClose: Number(prev4HClose.toFixed(2))
    },
    filters: {
      nightSession: isNightSession,
      majorTrend1D: majorTrendPassed,
      adxStrength: adxPassed,
      rsiPullback4H: rsiInZone,
      bullishBounce4H,
      entryTrigger4H: entryTriggerPassed
    },
    opportunityScore: score.total,
    scoreBreakdown: {
      trendStrengthScore: score.trendStrengthScore,
      upsideRoomScore: score.upsideRoomScore,
      momentumScore: score.momentumScore,
      distEma50Pct: score.distEma50Pct,
      distEma200Pct: score.distEma200Pct
    },
    opportunityRank: 0,
    isTopPick: false,
    isWatchlistTop: false,
    buyQualified: strictBuyMatched && !activePosition,
    status,
    event,
    eventMessage,
    pnlPct: myPosition ? myPosition.pnlPct : pnlPct,
    myPosition,
    tradePlan,
    activePosition: nextPosition
  };
}

/**
 * Format Telegram alert message for Top 1 Pick BUY or TP_HIT (+25%) ONLY.
 * @param {any} stock
 * @param {number} usdThbRate
 * @param {any} sessionInfo
 */
export function formatDrEventTelegramMessage(stock, usdThbRate, sessionInfo) {
  const { tradePlan, indicators, scoreBreakdown } = stock;
  const tpLabel = `+${tradePlan.tpPct.toFixed(1)}%`;
  const dist200 =
    scoreBreakdown?.distEma200Pct !== null && scoreBreakdown?.distEma200Pct !== undefined
      ? `${scoreBreakdown.distEma200Pct >= 0 ? '+' : ''}${scoreBreakdown.distEma200Pct.toFixed(1)}%`
      : '--';
  const dist50 =
    scoreBreakdown?.distEma50Pct !== null && scoreBreakdown?.distEma50Pct !== undefined
      ? `${scoreBreakdown.distEma50Pct >= 0 ? '+' : ''}${scoreBreakdown.distEma50Pct.toFixed(1)}%`
      : '--';

  const header =
    stock.event === 'TP_HIT'
      ? `🎯 <b>DR80 TAKE PROFIT (${tpLabel}) — ${stock.symbol} (${stock.ticker})</b>`
      : `🏆 <b>DR80 TOP 1 PICK — SPOT BUY SIGNAL (${stock.symbol} / ${stock.ticker})</b>`;

  const actionLine =
    stock.event === 'TP_HIT'
      ? `📌 <b>คำสั่ง:</b> ราคาชนเป้าหมายทำกำไร TP (${tpLabel}) — ปิดทำกำไรรอบใหญ่ทั้งหมด`
      : `📌 <b>คำสั่ง:</b> เข้าซื้อ Spot Buy-Only อันดับ #1 ที่มีโอกาสทำกำไรสูงสุดในรอบนี้`;

  return [
    header,
    `━━━━━━━━━━━━━━━━━━`,
    actionLine,
    `⭐ <b>Opportunity Score:</b> <b>${stock.opportunityScore ?? 0}%</b> (ADX ${scoreBreakdown?.trendStrengthScore ?? 0}/35 · RSI Upside ${scoreBreakdown?.upsideRoomScore ?? 0}/35 · EMA Momentum ${scoreBreakdown?.momentumScore ?? 0}/30)`,
    `🇹🇭 <b>ราคา ${stock.symbol}:</b> <b>${stock.drPriceThb.toFixed(2)} บาท</b>`,
    `🇺🇸 <b>หุ้นแม่ ${stock.ticker}:</b> <b>$${stock.parentPriceUsd.toFixed(2)}</b> (USD/THB: ${usdThbRate.toFixed(3)})`,
    ...(stock.event === 'TP_HIT'
      ? [`📈 <b>กำไรรอบนี้:</b> <b>+${stock.pnlPct.toFixed(2)}%</b>`]
      : []),
    `━━━━━━━━━━━━━━━━━━`,
    `🎯 <b>แผนถือ Spot Buy-Only (Single TP ${tpLabel}):</b>`,
    `• จุดเข้าซื้อ (Entry): <b>${tradePlan.entryThb.toFixed(2)} บ.</b> ($${tradePlan.entryUsd.toFixed(2)})`,
    `• เป้าหมายทำกำไรเดียว (TP ${tpLabel}): <b>${tradePlan.tpThb.toFixed(2)} บ.</b> ($${tradePlan.tpUsd.toFixed(2)})`,
    `━━━━━━━━━━━━━━━━━━`,
    `📊 <b>เหตุผลทางเทคนิค (Balanced Uptrend Filter):</b>`,
    `• 1D Trend: ยืนเหนือ EMA200 $${indicators.ema200_1D ?? '--'} (${dist200}) | EMA50 $${indicators.ema50_1D ?? '--'} (${dist50})`,
    `• 1D ADX (14): <b>${indicators.adx1D ?? '--'}</b> (เกณฑ์ ≥ 20) · 4H RSI (14): <b>${indicators.rsi4H ?? '--'}</b> (กรอบ 40–55 กลับตัวขึ้น)`,
    `⏱ <i>${sessionInfo.dateKey} ${sessionInfo.timeText} น. (Asia/Bangkok)</i>`
  ].join('\n');
}

/**
 * Format Telegram summary message for manual ?test=1 check (Top 1 Pick + Opportunity Scores).
 * @param {any[]} stocks
 * @param {number} usdThbRate
 * @param {any} sessionInfo
 */
export function formatDrTestTelegramMessage(stocks, usdThbRate, sessionInfo) {
  const tpLabel = `+${DR80_STRATEGY_CONFIG.tpPct.toFixed(1)}%`;
  const hasBuyTopPick = stocks.some((x) => x.ok && x.isTopPick && x.status === 'BUY');
  const rows = stocks.map((s) => {
    if (!s.ok) return `• <b>${s.symbol}</b>: ดึงข้อมูลไม่สำเร็จ`;
    const isBuyTopPick = s.isTopPick && s.status === 'BUY';
    const isWatchlistLeader =
      !hasBuyTopPick && (Boolean(s.isWatchlistTop) || s.opportunityRank === 1);
    const topTag = isBuyTopPick
      ? '🏆 TOP PICK · '
      : isWatchlistLeader
      ? '👀 WATCHLIST #1 · '
      : '';
    const trendTag = s.filters.majorTrend1D ? 'Uptrend' : 'Below EMA200';
    let portfolioSuffix = '';
    if (s.myPosition && s.myPosition.costBasisThb > 0) {
      const mp = s.myPosition;
      const pnlSign = mp.pnlPct >= 0 ? '+' : '';
      const tpDistText = mp.tpReached
        ? `🎯 ถึงเป้า TP (+${mp.tpPct.toFixed(0)}%) แล้ว!`
        : `เหลืออีก +${mp.distanceToTpPct.toFixed(2)}% ถึง TP (+${mp.tpPct.toFixed(0)}% = ${mp.tpThb.toFixed(2)} บ.)`;
      portfolioSuffix = `\n   💼 <i>พอร์ตฉัน: ทุน ${mp.costBasisThb.toFixed(2)} บ. | กำไรปัจจุบัน <b>${pnlSign}${mp.pnlPct.toFixed(2)}%</b> | ${tpDistText}</i>`;
    }
    return `• ${topTag}<b>${s.symbol}</b> [Score <b>${s.opportunityScore}%</b>] (${s.drPriceThb.toFixed(2)} บ. → TP ${s.tradePlan.tpThb.toFixed(2)} บ.) · ${trendTag} · ADX ${s.indicators.adx1D ?? '--'} · RSI4H ${s.indicators.rsi4H ?? '--'} → <b>${s.status}</b>${portfolioSuffix}`;
  });

  return [
    `🔔 <b>DR80 Scanner — Top 1 Best Pick (Spot Buy-Only · TP ${tpLabel})</b> <i>[ทดสอบ]</i>`,
    `━━━━━━━━━━━━━━━━━━`,
    `🕒 เวลาไทย: วัน${sessionInfo.dayName} ${sessionInfo.dateKey} ${sessionInfo.timeText} น.`,
    `🌙 Night Session (19:00–03:00 น.): <b>${sessionInfo.isNightSession ? 'เปิดสแกน' : 'นอกเวลา (โหมดเงียบ)'}</b>`,
    `💱 อัตราแลกเปลี่ยน USD/THB: <b>${usdThbRate.toFixed(3)} บาท</b>`,
    `━━━━━━━━━━━━━━━━━━`,
    ...rows,
    `━━━━━━━━━━━━━━━━━━`,
    `✅ <i>โหมดเงียบอัตโนมัติ: คัดแจ้งเตือนเฉพาะ Top 1 Pick (BUY) และ TP (${tpLabel}) เท่านั้น</i>`
  ].join('\n');
}

/**
 * Fetch and evaluate all 5 DR80 stocks in parallel.
 * @param {{
 *   isNightSession: boolean,
 *   activePositionsMap: Record<string, any>,
 *   diagnostics?: Array<Record<string, unknown>>
 * }} params
 */
export async function scanAllDr80Stocks({
  isNightSession,
  activePositionsMap,
  costBasisMap = {},
  diagnostics
}) {
  const usdThb = await fetchUsdThbRate(diagnostics);

  const stockTasks = DR80_UNIVERSE.map(async (item) => {
    const started = Date.now();
    try {
      const [drRes, parent1DRes, parent4HRes] = await Promise.all([
        fetchYahooChart(item.drSymbol, '1d', '5d', false).catch(() => null),
        fetchYahooChart(item.ticker, '1d', '2y', false),
        fetchYahooChart(item.ticker, '1h', '3mo', true)
      ]);

      const drPriceThb = drRes?.livePrice ?? 0;
      const drChangePct = drRes?.changePct ?? parent1DRes.changePct;

      diagnostics?.push({
        provider: `Yahoo Finance DR80 (${item.symbol}/${item.ticker})`,
        ok: true,
        durationMs: Date.now() - started
      });

      return evaluateDrStock({
        item,
        drPriceThb,
        drChangePct,
        parentPriceUsd: parent1DRes.livePrice,
        parentChangePct: parent1DRes.changePct,
        bars1D: parent1DRes.bars,
        bars4H: parent4HRes.bars,
        isNightSession,
        activePosition: activePositionsMap[item.symbol] || null,
        costBasisThb: costBasisMap[item.symbol] ?? null,
        usdThbRate: usdThb.rate
      });
    } catch (err) {
      const errMsg = sanitizeErrorMessage(err, `ดึงข้อมูล ${item.symbol} ไม่สำเร็จ`);
      diagnostics?.push({
        provider: `Yahoo Finance DR80 (${item.symbol}/${item.ticker})`,
        ok: false,
        error: errMsg,
        durationMs: Date.now() - started
      });
      return {
        symbol: item.symbol,
        drSymbol: item.drSymbol,
        ticker: item.ticker,
        name: item.name,
        ok: false,
        error: errMsg,
        drPriceThb: 0,
        drChangePct: 0,
        parentPriceUsd: 0,
        parentChangePct: 0,
        indicators: {
          ema50_1D: null,
          ema200_1D: null,
          adx1D: null,
          plusDi1D: null,
          minusDi1D: null,
          rsi4H: null,
          prevRsi4H: null,
          last4HClose: 0,
          prev4HClose: 0
        },
        filters: {
          nightSession: isNightSession,
          majorTrend1D: false,
          adxStrength: false,
          rsiPullback4H: false,
          bullishBounce4H: false,
          entryTrigger4H: false
        },
        opportunityScore: 0,
        scoreBreakdown: {
          trendStrengthScore: 0,
          upsideRoomScore: 0,
          momentumScore: 0,
          distEma50Pct: null,
          distEma200Pct: null
        },
        opportunityRank: 5,
        isTopPick: false,
        isWatchlistTop: false,
        buyQualified: false,
        status: 'ERROR',
        event: 'NONE',
        eventMessage: errMsg,
        pnlPct: 0,
        myPosition: null,
        tradePlan: buildDrTradePlan(0, 0, DR80_STRATEGY_CONFIG.tpPct),
        activePosition: activePositionsMap[item.symbol] || null
      };
    }
  });

  const rawStocks = await Promise.all(stockTasks);
  const { stocks, topPickSymbol, buyCandidatesCount } = rankAndSelectTopPick(rawStocks);
  return { usdThb, stocks, topPickSymbol, buyCandidatesCount };
}

/**
 * Vercel Serverless Function (Node.js ESM) for /api/cron-dr.
 * - Cron mode (default): Runs hourly 19:00-03:00 Asia/Bangkok Mon-Fri via Vercel Cron; strict Silent Mode;
 *   alerts TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID_DR ONLY on BUY or TP_HIT (+25.0%). No Stop Loss.
 * - Preview mode (?mode=preview): Returns live 5-stock scan JSON for the DR80 Scanner tab without sending Telegram.
 * - Test mode (?test=1): Sends a manual DR80 status summary to TELEGRAM_CHAT_ID_DR anytime.
 * @param {any} req
 * @param {any} res
 */
export default async function handler(req, res) {
  const diagnostics = [];
  const endpointPath = String(req?.url || '/api/cron-dr').split('?')[0];
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  try {
    if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'HEAD') {
      return res.status(405).json({
        success: false,
        status: 'METHOD_NOT_ALLOWED',
        endpoint: endpointPath,
        method: req.method,
        error: 'รองรับเฉพาะเมธอด GET, POST และ HEAD เท่านั้น',
        checkedAt: new Date().toISOString()
      });
    }

    const params = getMergedRequestParams(req);
    const mode = String(params.mode || 'cron').toLowerCase();
    const isPreview = mode === 'preview';
    const testParam = String(params.test ?? '').toLowerCase();
    const isTest = testParam === '1' || testParam === 'true';

    // Require optional CRON_SECRET on non-preview cron calls
    if (!isPreview && !verifyCronSecret(req)) {
      return res.status(401).json({
        success: false,
        status: 'UNAUTHORIZED',
        endpoint: endpointPath,
        method: req.method,
        error: 'Unauthorized cron request: invalid secret',
        checkedAt: new Date().toISOString()
      });
    }

    if (req.method === 'HEAD') {
      return res.status(200).end();
    }

    const sessionInfo = getDrNightSessionInfo();

    // Strict Night Session Filter (19:00 - 03:00 Asia/Bangkok) for automated cron runs
    if (!isPreview && !isTest && !sessionInfo.isNightSession) {
      return res.status(200).json({
        success: true,
        status: 'silent',
        trend: 'outside_night_session',
        endpoint: endpointPath,
        method: req.method,
        session: {
          isNightSession: false,
          window: sessionInfo.windowLabel,
          thailandTime: `วัน${sessionInfo.dayName} ${sessionInfo.dateKey} ${sessionInfo.timeText} Asia/Bangkok`
        },
        alertsSent: 0,
        checkedAt: new Date().toISOString()
      });
    }

    // Use client-supplied activePositions in preview mode (non-mutating), or serverActivePositions in cron mode
    const clientPositions =
      isPreview &&
      params.activePositions &&
      typeof params.activePositions === 'object' &&
      !Array.isArray(params.activePositions)
        ? /** @type {Record<string, any>} */ (params.activePositions)
        : null;

    const costBasisMap = parseCostBasisMap(params.costBasisMap ?? params.costBasis);
    const positionsInput = clientPositions ?? serverActivePositions;
    const { usdThb, stocks, topPickSymbol, buyCandidatesCount } = await scanAllDr80Stocks({
      isNightSession: sessionInfo.isNightSession,
      activePositionsMap: positionsInput,
      costBasisMap,
      diagnostics
    });

    const successfulCount = stocks.filter((s) => s.ok).length;
    if (successfulCount === 0) {
      return res.status(502).json({
        success: false,
        status: 'EXTERNAL_API_ERROR',
        stage: 'DR80_MARKET_FETCH',
        endpoint: endpointPath,
        method: req.method,
        error: 'ไม่สามารถดึงข้อมูลหุ้น DR80 จาก Yahoo Finance ได้เลยในขณะนี้',
        providers: diagnostics,
        checkedAt: new Date().toISOString()
      });
    }

    // Preview mode for frontend UI tab (zero Telegram dispatch, does not mutate server cron state)
    if (isPreview) {
      return res.status(200).json({
        success: true,
        status: 'preview_ok',
        endpoint: endpointPath,
        method: req.method,
        strategy: 'DR80_TOP1_PICK_SPOT_BUY_ONLY_TP_25',
        topPickSymbol,
        buyCandidatesCount,
        session: {
          isNightSession: sessionInfo.isNightSession,
          window: sessionInfo.windowLabel,
          thailandDateKey: sessionInfo.dateKey,
          thailandTimeText: sessionInfo.timeText,
          thailandDayName: sessionInfo.dayName
        },
        usdThb,
        stocks,
        providers: diagnostics,
        checkedAt: new Date().toISOString()
      });
    }

    const { envBotToken, envChatIdDr } = getEnvDrTelegramCredentials();
    const notifyMode = String(params.notify || 'telegram').toLowerCase();
    const canNotify = notifyMode !== 'none' && Boolean(envBotToken && envChatIdDr);

    // Manual browser URL test (?test=1)
    if (isTest) {
      const testMsg = formatDrTestTelegramMessage(stocks, usdThb.rate, sessionInfo);
      if (!envBotToken || !envChatIdDr) {
        return res.status(400).json({
          success: false,
          status: 'telegram_unconfigured',
          error: 'กรุณาตั้งค่า TELEGRAM_BOT_TOKEN และ TELEGRAM_CHAT_ID_DR ใน Environment Variables ก่อนทดสอบ',
          topPickSymbol,
          session: {
            isNightSession: sessionInfo.isNightSession,
            window: sessionInfo.windowLabel,
            thailandTime: `วัน${sessionInfo.dayName} ${sessionInfo.dateKey} ${sessionInfo.timeText} Asia/Bangkok`
          },
          usdThb,
          stocks,
          checkedAt: new Date().toISOString()
        });
      }

      const tgRes = await dispatchTelegramSend({
        botToken: envBotToken,
        chatId: envChatIdDr,
        message: testMsg,
        parseMode: 'HTML'
      });

      return res.status(tgRes.status === 200 ? 200 : 502).json({
        success: Boolean(tgRes.body.success),
        status: tgRes.body.success ? 'alert_sent' : 'telegram_error',
        test: true,
        topPickSymbol,
        dispatch: tgRes.body,
        usdThb,
        stocks,
        checkedAt: new Date().toISOString()
      });
    }

    // Automated Cron Run: Strict Top 1 Best Pick Only — send ONLY Top 1 BUY Pick (max 1) or TP_HIT (+25%)
    const topBuyStock = stocks.find((s) => s.ok && s.event === 'BUY' && s.isTopPick);
    const tpHitStocks = stocks.filter((s) => s.ok && s.event === 'TP_HIT');
    const actionable = [...(topBuyStock ? [topBuyStock] : []), ...tpHitStocks];
    const dispatchResults = [];

    for (const stock of actionable) {
      // Update warm-instance active position state
      if (stock.activePosition) {
        serverActivePositions[stock.symbol] = stock.activePosition;
      } else {
        delete serverActivePositions[stock.symbol];
      }

      if (canNotify) {
        const msg = formatDrEventTelegramMessage(stock, usdThb.rate, sessionInfo);
        const tgRes = await dispatchTelegramSend({
          botToken: envBotToken,
          chatId: envChatIdDr,
          message: msg,
          parseMode: 'HTML'
        });
        dispatchResults.push({
          symbol: stock.symbol,
          event: stock.event,
          opportunityScore: stock.opportunityScore,
          isTopPick: stock.isTopPick,
          ...tgRes.body
        });
      } else {
        dispatchResults.push({
          symbol: stock.symbol,
          event: stock.event,
          opportunityScore: stock.opportunityScore,
          isTopPick: stock.isTopPick,
          skipped: true,
          reason:
            notifyMode === 'none'
              ? 'notify=none'
              : 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID_DR not configured'
        });
      }
    }

    const alertsSent = dispatchResults.filter((r) => r.success).length;

    return res.status(200).json({
      success: true,
      status: alertsSent > 0 ? 'alert_sent' : 'silent',
      trend: actionable.length > 0 ? 'top_pick_detected' : 'no_buy_signal',
      endpoint: endpointPath,
      method: req.method,
      strategy: 'DR80_TOP1_PICK_SPOT_BUY_ONLY_TP_25',
      topPickSymbol,
      buyCandidatesCount,
      session: {
        isNightSession: sessionInfo.isNightSession,
        window: sessionInfo.windowLabel,
        thailandTime: `วัน${sessionInfo.dayName} ${sessionInfo.dateKey} ${sessionInfo.timeText} Asia/Bangkok`
      },
      usdThb,
      alertsSent,
      events: actionable.map((s) => ({
        symbol: s.symbol,
        event: s.event,
        isTopPick: s.isTopPick,
        opportunityScore: s.opportunityScore,
        drPriceThb: s.drPriceThb,
        parentPriceUsd: s.parentPriceUsd,
        pnlPct: s.pnlPct
      })),
      dispatch: dispatchResults,
      stocks,
      providers: diagnostics,
      checkedAt: new Date().toISOString()
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      status: 'CRON_DR_ERROR',
      endpoint: endpointPath,
      method: req?.method || 'GET',
      error: sanitizeErrorMessage(error, 'เกิดข้อผิดพลาดระหว่างสแกนหุ้น DR80'),
      providers: diagnostics,
      checkedAt: new Date().toISOString()
    });
  }
}
