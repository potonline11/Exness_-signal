import express from 'express';
import dotenv from 'dotenv';
import type { Candle, MeGoldSettings, UsdThbQuote, XauSpotQuote } from './src/types/trading.js';
import type { LunaCandle, LunaTickerQuote } from './src/types/luna.js';
import {
  DEFAULT_MEGOLD_SETTINGS,
  DEFAULT_MULTIPLIER_9999,
  evaluateMeGoldMacro,
  formatTelegramMacroSellMessage,
  formatTelegramMacroSignalMessage,
  formatTelegramMorningReport,
  getThailandTimeInfo
} from './src/utils/meGoldEngine.js';
import { evaluateBitkubLuna4H, formatTelegramLunaMessage } from './src/utils/lunaEngine.js';
import cronLunaHandler from './api/cron-luna.js';

dotenv.config();

const notificationLogs: Array<{
  id: string;
  timestamp: string;
  message: string;
  success: boolean;
  target: string;
}> = [];

// Warm-instance server cron state (independent 24h Buy & Sell cooldowns + 1x/weekday morning report + LUNA 24h cooldown)
const cronState = {
  lastSignalAlertAt: 0,
  lastSellSignalAlertAt: 0,
  lastMorningReportDate: '',
  lastLunaBuyAlertAt: 0
};

let cachedLunaPayload: {
  candles: LunaCandle[];
  ticker: LunaTickerQuote;
  fetchedAt: number;
} | null = null;

// Cached live USD/THB exchange rate (refreshed every 60s)
let cachedUsdThb: UsdThbQuote = {
  rate: 34.25,
  source: 'Cached Reference Rate',
  updatedAt: 0
};

let cachedFxDailyHistory: Array<{ time: number; rate: number }> = [];
let cachedFxDailyAt = 0;

let cachedFx4HHistory: Array<{ time: number; rate: number }> = [];
let cachedFx4HAt = 0;

function getEnvTelegramCredentials() {
  const rawToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const rawChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  const envBotToken = rawToken && rawToken !== 'MY_TELEGRAM_BOT_TOKEN' ? rawToken : '';
  const envChatId = rawChatId && rawChatId !== 'MY_TELEGRAM_CHAT_ID' ? rawChatId : '';
  return { envBotToken, envChatId };
}

function isValidTelegramTokenFormat(token: string): boolean {
  return /^[0-9]{5,15}:[A-Za-z0-9_-]{20,80}$/.test(token);
}

function isValidChatIdFormat(chatId: string): boolean {
  return /^-?[0-9]{4,20}$/.test(chatId) || /^@[A-Za-z0-9_]{5,32}$/.test(chatId);
}

async function dispatchTelegramSend(params: {
  botToken?: string;
  chatId?: string;
  message: string;
  parseMode?: string;
}) {
  const { envBotToken, envChatId } = getEnvTelegramCredentials();
  const uiToken = typeof params.botToken === 'string' ? params.botToken.trim() : '';
  const uiChatId = typeof params.chatId === 'string' ? params.chatId.trim() : '';

  const activeToken = uiToken || envBotToken;
  const activeChatId = uiChatId || envChatId;
  const usedSource =
    uiToken && uiChatId
      ? 'ui_override'
      : envBotToken && envChatId
      ? 'env_secrets'
      : 'unconfigured';

  if (!activeToken || !activeChatId) {
    return {
      status: 400,
      body: {
        success: false,
        mode: 'unconfigured',
        usedSource,
        error:
          'กรุณากรอก Telegram Bot Token และ Chat ID ในหน้าต่างตั้งค่า หรือกำหนดไว้ใน Environment Secrets'
      }
    };
  }

  if (!isValidTelegramTokenFormat(activeToken)) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'รูปแบบ Telegram Bot Token ไม่ถูกต้อง'
      }
    };
  }

  if (!isValidChatIdFormat(activeChatId)) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'รูปแบบ Telegram Chat ID ไม่ถูกต้อง'
      }
    };
  }

  const safeParseMode = params.parseMode === 'Markdown' ? 'Markdown' : 'HTML';
  const safeMessage = String(params.message || '').slice(0, 4000);

  const response = await fetch(
    `https://api.telegram.org/bot${encodeURIComponent(activeToken)}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: activeChatId,
        text: safeMessage,
        parse_mode: safeParseMode,
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(7000)
    }
  );

  const data = await response.json().catch(() => ({}));
  const isSuccess = Boolean(response.ok && data?.ok);

  const logEntry = {
    id: 'tg_msg_' + Date.now(),
    timestamp: new Date().toISOString(),
    message: safeMessage,
    success: isSuccess,
    target: isSuccess
      ? `Telegram (${usedSource === 'env_secrets' ? 'Env Secrets' : 'Settings'}) -> ${activeChatId}`
      : `Telegram Error: ${data?.description || response.statusText}`
  };
  notificationLogs.unshift(logEntry);
  if (notificationLogs.length > 50) notificationLogs.pop();

  if (!isSuccess) {
    return {
      status: response.status || 400,
      body: {
        success: false,
        error: data?.description || `Telegram API Error (HTTP ${response.status})`
      }
    };
  }

  return {
    status: 200,
    body: {
      success: true,
      mode: 'live',
      usedSource,
      message: 'ส่งข้อความเข้ากลุ่ม Telegram เรียบร้อยแล้ว'
    }
  };
}

// Fetch live USD/THB exchange rate with multi-provider fallbacks
async function fetchUsdThbRate(): Promise<UsdThbQuote> {
  const now = Date.now();
  if (cachedUsdThb.updatedAt > 0 && now - cachedUsdThb.updatedAt < 55_000) {
    return cachedUsdThb;
  }

  try {
    const res = await fetch(
      'https://query1.finance.yahoo.com/v8/finance/chart/THB=X?interval=5m&range=1d',
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500)
      }
    );
    if (res.ok) {
      const data = await res.json();
      const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof price === 'number' && price > 20 && price < 60) {
        cachedUsdThb = {
          rate: Number(price.toFixed(4)),
          source: 'Yahoo Finance FX (USD/THB)',
          updatedAt: now
        };
        return cachedUsdThb;
      }
    }
  } catch {
    // Fallback below
  }

  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(4500)
    });
    if (res.ok) {
      const data = await res.json();
      const rate = data?.rates?.THB;
      if (typeof rate === 'number' && rate > 20 && rate < 60) {
        cachedUsdThb = {
          rate: Number(rate.toFixed(4)),
          source: 'Open ER-API (USD/THB)',
          updatedAt: now
        };
        return cachedUsdThb;
      }
    }
  } catch {
    // Fallback below
  }

  try {
    const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=THB', {
      signal: AbortSignal.timeout(4500)
    });
    if (res.ok) {
      const data = await res.json();
      const rate = data?.rates?.THB;
      if (typeof rate === 'number' && rate > 20 && rate < 60) {
        cachedUsdThb = {
          rate: Number(rate.toFixed(4)),
          source: 'Frankfurter ECB (USD/THB)',
          updatedAt: now
        };
        return cachedUsdThb;
      }
    }
  } catch {
    // Keep cached rate
  }

  return cachedUsdThb;
}

async function fetchYahooFxSeries(
  interval: '1d' | '1h',
  range: '2y' | '3mo'
): Promise<Array<{ time: number; rate: number }>> {
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/THB=X?interval=${interval}&range=${range}`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(5500)
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const timestamps: number[] = result?.timestamp || [];
    const closes: Array<number | null> = result?.indicators?.quote?.[0]?.close || [];
    const points: Array<{ time: number; rate: number }> = [];
    for (let i = 0; i < timestamps.length; i++) {
      const rate = closes[i];
      if (typeof rate === 'number' && rate > 20 && rate < 60) {
        points.push({ time: timestamps[i] * 1000, rate: Number(rate.toFixed(4)) });
      }
    }
    return points;
  } catch {
    return [];
  }
}

async function fetchUsdThbMacroHistories(): Promise<{
  fxDaily: Array<{ time: number; rate: number }>;
  fx4H: Array<{ time: number; rate: number }>;
}> {
  const now = Date.now();
  const tasks: Array<Promise<void>> = [];

  if (cachedFxDailyHistory.length === 0 || now - cachedFxDailyAt > 30 * 60_000) {
    tasks.push(
      fetchYahooFxSeries('1d', '2y').then(pts => {
        if (pts.length > 0) {
          cachedFxDailyHistory = pts;
          cachedFxDailyAt = now;
        }
      })
    );
  }

  if (cachedFx4HHistory.length === 0 || now - cachedFx4HAt > 10 * 60_000) {
    tasks.push(
      fetchYahooFxSeries('1h', '3mo').then(pts => {
        if (pts.length > 0) {
          cachedFx4HHistory = pts;
          cachedFx4HAt = now;
        }
      })
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }

  return {
    fxDaily: cachedFxDailyHistory,
    fx4H: cachedFx4HHistory.length > 0 ? cachedFx4HHistory : cachedFxDailyHistory
  };
}

function alignUsdThbToCandles(
  candles: Candle[],
  fxHistory: Array<{ time: number; rate: number }>,
  liveRate: number
): Candle[] {
  if (!candles.length) return candles;
  if (!fxHistory.length) {
    return candles.map(c => ({ ...c, usdThb: liveRate }));
  }

  let fxIdx = 0;
  let lastKnownFx = fxHistory[0].rate;
  const lastCandleIdx = candles.length - 1;

  return candles.map((c, idx) => {
    if (idx === lastCandleIdx) {
      return { ...c, usdThb: liveRate };
    }
    while (fxIdx < fxHistory.length && fxHistory[fxIdx].time <= c.time) {
      lastKnownFx = fxHistory[fxIdx].rate;
      fxIdx++;
    }
    return { ...c, usdThb: lastKnownFx };
  });
}

// Fetch live XAU/USD spot quote (Swissquote -> Binance PAXG -> Yahoo GC=F)
async function fetchLiveSpotQuote(): Promise<XauSpotQuote> {
  try {
    const res = await fetch(
      'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD',
      { signal: AbortSignal.timeout(4000) }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        for (const serverEntry of data) {
          const profiles = serverEntry?.spreadProfilePrices;
          if (Array.isArray(profiles) && profiles.length > 0) {
            const elite =
              profiles.find((p: { spreadProfile?: string }) => p.spreadProfile === 'elite') ||
              profiles.find((p: { spreadProfile?: string }) => p.spreadProfile === 'prime') ||
              profiles[0];
            if (elite && typeof elite.bid === 'number' && typeof elite.ask === 'number') {
              const bid = Number(elite.bid.toFixed(2));
              const ask = Number(elite.ask.toFixed(2));
              return {
                bid,
                ask,
                price: bid,
                change1h: 0,
                change1hPct: 0,
                source: 'Swissquote Live Spot XAU/USD',
                timestamp: serverEntry.ts || Date.now()
              };
            }
          }
        }
      }
    }
  } catch {
    // Fallback below
  }

  try {
    const res = await fetch('https://api.binance.com/api/v3/ticker/bookTicker?symbol=PAXGUSDT', {
      signal: AbortSignal.timeout(4000)
    });
    if (res.ok) {
      const d = await res.json();
      const bid = Number(parseFloat(d.bidPrice).toFixed(2));
      const ask = Number(parseFloat(d.askPrice).toFixed(2));
      return {
        bid,
        ask,
        price: bid,
        change1h: 0,
        change1hPct: 0,
        source: 'Binance Gold Spot (PAXG/USDT)',
        timestamp: Date.now()
      };
    }
  } catch {
    // Fallback below
  }

  const yRes = await fetch(
    'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1d&range=5d',
    {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4500)
    }
  );
  if (yRes.ok) {
    const yData = await yRes.json();
    const meta = yData?.chart?.result?.[0]?.meta;
    if (typeof meta?.regularMarketPrice === 'number') {
      const bid = Number(meta.regularMarketPrice.toFixed(2));
      return {
        bid,
        ask: Number((bid + 0.3).toFixed(2)),
        price: bid,
        change1h: 0,
        change1hPct: 0,
        source: 'COMEX Gold Futures (GC=F)',
        timestamp: Date.now()
      };
    }
  }

  throw new Error('ไม่สามารถดึงราคา XAUUSD แบบ Real-time ได้ในขณะนี้');
}

function normalizeBinanceKlines(rawKlines: Array<Array<string | number>>, liveSpot: number): Candle[] {
  if (!Array.isArray(rawKlines) || rawKlines.length === 0) return [];
  const lastRawClose = parseFloat(String(rawKlines[rawKlines.length - 1][4]));
  const basisDelta = liveSpot - lastRawClose;

  return rawKlines.map((k, idx) => {
    const open = Number((parseFloat(String(k[1])) + basisDelta).toFixed(2));
    const high = Number((parseFloat(String(k[2])) + basisDelta).toFixed(2));
    const low = Number((parseFloat(String(k[3])) + basisDelta).toFixed(2));
    const close =
      idx === rawKlines.length - 1
        ? liveSpot
        : Number((parseFloat(String(k[4])) + basisDelta).toFixed(2));
    return {
      time: Number(k[0]),
      open,
      high: Math.max(high, close, open),
      low: Math.min(low, close, open),
      close,
      volume: Math.round(parseFloat(String(k[5])) * 100) || 50
    };
  });
}

async function fetchYahooGoldFallback(
  interval: '1h' | '1d',
  range: '3mo' | '2y',
  liveSpot: number,
  aggregateTo4H: boolean
): Promise<Candle[]> {
  try {
    const yRes = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${interval}&range=${range}`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(6000)
      }
    );
    if (!yRes.ok) return [];
    const yData = await yRes.json();
    const result = yData?.chart?.result?.[0];
    const timestamps: number[] = result?.timestamp || [];
    const q = result?.indicators?.quote?.[0] || {};
    const rawList: Candle[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      if (q.open?.[i] != null && q.close?.[i] != null) {
        rawList.push({
          time: timestamps[i] * 1000,
          open: q.open[i],
          high: q.high[i] ?? q.close[i],
          low: q.low[i] ?? q.close[i],
          close: q.close[i],
          volume: q.volume?.[i] || 50
        });
      }
    }
    if (rawList.length === 0) return [];

    let grouped = rawList;
    if (aggregateTo4H) {
      const bucketMs = 4 * 3600 * 1000;
      const map = new Map<number, Candle>();
      for (const c of rawList) {
        const key = Math.floor(c.time / bucketMs) * bucketMs;
        const existing = map.get(key);
        if (!existing) {
          map.set(key, { ...c, time: key });
        } else {
          existing.high = Math.max(existing.high, c.high);
          existing.low = Math.min(existing.low, c.low);
          existing.close = c.close;
          existing.volume += c.volume;
        }
      }
      grouped = Array.from(map.values()).sort((a, b) => a.time - b.time);
    }

    const sliced = grouped.slice(-300);
    const basisDelta = liveSpot - sliced[sliced.length - 1].close;
    return sliced.map((c, idx, arr) => {
      const open = Number((c.open + basisDelta).toFixed(2));
      const high = Number((c.high + basisDelta).toFixed(2));
      const low = Number((c.low + basisDelta).toFixed(2));
      const close = idx === arr.length - 1 ? liveSpot : Number((c.close + basisDelta).toFixed(2));
      return {
        time: c.time,
        open,
        high: Math.max(high, close, open),
        low: Math.min(low, close, open),
        close,
        volume: c.volume
      };
    });
  } catch {
    return [];
  }
}

// Fetch 4H (300 bars) and 1D (300 bars) XAUUSD candles aligned to live spot
async function fetchXauUsdMacroData(): Promise<{
  quote: XauSpotQuote;
  candles4H: Candle[];
  candles1D: Candle[];
}> {
  const [quote, res4H, res1D] = await Promise.all([
    fetchLiveSpotQuote(),
    fetch('https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=4h&limit=300', {
      signal: AbortSignal.timeout(5500)
    }).catch(() => null),
    fetch('https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=1d&limit=300', {
      signal: AbortSignal.timeout(5500)
    }).catch(() => null)
  ]);

  let candles4H: Candle[] = [];
  let candles1D: Candle[] = [];

  if (res4H && res4H.ok) {
    const raw4H = await res4H.json();
    if (Array.isArray(raw4H) && raw4H.length >= 220) {
      candles4H = normalizeBinanceKlines(raw4H, quote.bid);
    }
  }

  if (res1D && res1D.ok) {
    const raw1D = await res1D.json();
    if (Array.isArray(raw1D) && raw1D.length >= 220) {
      candles1D = normalizeBinanceKlines(raw1D, quote.bid);
    }
  }

  // Fallback to Yahoo GC=F if either timeframe had insufficient bars
  const fallbacks: Array<Promise<void>> = [];
  if (candles4H.length < 220) {
    fallbacks.push(
      fetchYahooGoldFallback('1h', '3mo', quote.bid, true).then(bars => {
        if (bars.length > candles4H.length) candles4H = bars;
      })
    );
  }
  if (candles1D.length < 220) {
    fallbacks.push(
      fetchYahooGoldFallback('1d', '2y', quote.bid, false).then(bars => {
        if (bars.length > candles1D.length) candles1D = bars;
      })
    );
  }
  if (fallbacks.length > 0) {
    await Promise.all(fallbacks);
  }

  if (candles4H.length >= 2) {
    const prevClose = candles4H[candles4H.length - 2].close;
    const diff = Number((quote.bid - prevClose).toFixed(2));
    const pct = prevClose > 0 ? Number(((diff / prevClose) * 100).toFixed(2)) : 0;
    quote.change1h = diff;
    quote.change1hPct = pct;
  }

  return { quote, candles4H, candles1D };
}

function parseCronSettings(query: Record<string, unknown>): MeGoldSettings {
  const multRaw = Number(query.multiplier);
  const multiplier =
    Number.isFinite(multRaw) && multRaw > 0.1 && multRaw < 2 ? multRaw : DEFAULT_MULTIPLIER_9999;
  const cdRaw = Number(query.cooldownHours);
  const cooldownHours = Number.isFinite(cdRaw) && cdRaw >= 0 && cdRaw <= 168 ? cdRaw : 24;

  return {
    ...DEFAULT_MEGOLD_SETTINGS,
    multiplier,
    cooldownHours
  };
}

// Fetch live Bitkub LUNA_THB 4H (resolution=240, >= 250 bars) + live ticker server-side (zero CORS issues)
async function fetchBitkubLuna4HData(): Promise<{
  candles: LunaCandle[];
  ticker: LunaTickerQuote;
}> {
  const nowMs = Date.now();
  if (cachedLunaPayload && nowMs - cachedLunaPayload.fetchedAt < 15_000) {
    return {
      candles: cachedLunaPayload.candles,
      ticker: cachedLunaPayload.ticker
    };
  }

  const nowSec = Math.floor(nowMs / 1000);
  // Request 320 bars of 4H (240 minutes) so EMA 200 has abundant warmup
  const fromSec = nowSec - 320 * 4 * 3600;
  const historyUrl = `https://api.bitkub.com/tradingview/history?symbol=LUNA_THB&resolution=240&from=${fromSec}&to=${nowSec}`;
  const tickerUrl = 'https://api.bitkub.com/api/v3/market/ticker';

  const [histRes, tickerRes] = await Promise.all([
    fetch(historyUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'MEGoldLunaScanner/1.0' },
      signal: AbortSignal.timeout(7000)
    }),
    fetch(tickerUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'MEGoldLunaScanner/1.0' },
      signal: AbortSignal.timeout(5000)
    }).catch(() => null)
  ]);

  if (!histRes.ok) {
    throw new Error(`Bitkub API ตอบกลับสถานะ HTTP ${histRes.status}`);
  }

  const histData = (await histRes.json()) as {
    s?: string;
    t?: number[];
    o?: number[];
    h?: number[];
    l?: number[];
    c?: number[];
    v?: number[];
  };

  if (
    histData?.s !== 'ok' ||
    !Array.isArray(histData.t) ||
    !Array.isArray(histData.c) ||
    histData.c.length === 0
  ) {
    throw new Error('ไม่สามารถดึงข้อมูลแท่งเทียน 4H ของ LUNA_THB จาก Bitkub ได้');
  }

  const len = Math.min(
    histData.t.length,
    histData.o?.length ?? 0,
    histData.h?.length ?? 0,
    histData.l?.length ?? 0,
    histData.c.length,
    histData.v?.length ?? 0
  );

  const candles: LunaCandle[] = [];
  for (let i = 0; i < len; i++) {
    const tSec = Number(histData.t[i]);
    const open = Number(histData.o?.[i]);
    const high = Number(histData.h?.[i]);
    const low = Number(histData.l?.[i]);
    const close = Number(histData.c[i]);
    const volume = Number(histData.v?.[i]);
    if (
      Number.isFinite(tSec) &&
      Number.isFinite(open) &&
      Number.isFinite(high) &&
      Number.isFinite(low) &&
      Number.isFinite(close) &&
      Number.isFinite(volume) &&
      close > 0
    ) {
      candles.push({
        time: tSec * 1000,
        open,
        high: Math.max(high, open, close),
        low: Math.min(low, open, close),
        close,
        volume: Math.max(0, volume)
      });
    }
  }

  candles.sort((a, b) => a.time - b.time);
  const slicedCandles = candles.slice(-300);
  const lastCandle = slicedCandles[slicedCandles.length - 1];

  let ticker: LunaTickerQuote = {
    symbol: 'LUNA_THB',
    last: lastCandle?.close ?? 0,
    highestBid: lastCandle?.close ?? 0,
    lowestAsk: lastCandle?.close ?? 0,
    high24h: lastCandle?.high ?? 0,
    low24h: lastCandle?.low ?? 0,
    percentChange: 0,
    baseVolume: lastCandle?.volume ?? 0,
    quoteVolume: 0,
    source: 'Bitkub TradingView History (4H)',
    updatedAt: nowMs
  };

  if (tickerRes && tickerRes.ok) {
    const tickerList = await tickerRes.json().catch(() => null);
    if (Array.isArray(tickerList)) {
      const lunaRow = tickerList.find(
        (item: { symbol?: string }) => String(item?.symbol || '').toUpperCase() === 'LUNA_THB'
      );
      if (lunaRow) {
        const last = Number(lunaRow.last);
        if (Number.isFinite(last) && last > 0) {
          ticker = {
            symbol: 'LUNA_THB',
            last,
            highestBid: Number(lunaRow.highest_bid) || last,
            lowestAsk: Number(lunaRow.lowest_ask) || last,
            high24h: Number(lunaRow.high_24_hr) || last,
            low24h: Number(lunaRow.low_24_hr) || last,
            percentChange: Number(lunaRow.percent_change) || 0,
            baseVolume: Number(lunaRow.base_volume) || 0,
            quoteVolume: Number(lunaRow.quote_volume) || 0,
            source: 'Bitkub Live Market API (LUNA_THB)',
            updatedAt: nowMs
          };
        }
      }
    }
  }

  cachedLunaPayload = {
    candles: slicedCandles,
    ticker,
    fetchedAt: nowMs
  };

  return { candles: slicedCandles, ticker };
}

export function createApiApp(): express.Express {
  const app = express();

  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: true, limit: '64kb' }));

  // API: Telegram Env Status
  app.get('/api/telegram/status', (_req, res) => {
    const { envBotToken, envChatId } = getEnvTelegramCredentials();
    const maskedChatId = envChatId
      ? envChatId.length > 7
        ? `${envChatId.slice(0, 4)}••••${envChatId.slice(-3)}`
        : `${envChatId.slice(0, 2)}••••`
      : '';
    return res.json({
      hasEnvBotToken: Boolean(envBotToken),
      hasEnvChatId: Boolean(envChatId),
      configuredViaEnv: Boolean(envBotToken && envChatId),
      maskedChatId
    });
  });

  // API: Auto-detect Telegram Groups from Bot getUpdates
  app.post('/api/telegram/get-groups', async (req, res) => {
    try {
      const { envBotToken } = getEnvTelegramCredentials();
      const reqToken = typeof req.body?.botToken === 'string' ? req.body.botToken.trim() : '';
      const activeToken = reqToken || envBotToken;

      if (!activeToken || !isValidTelegramTokenFormat(activeToken)) {
        return res.status(400).json({
          success: false,
          error: 'กรุณาระบุ Telegram Bot Token ที่ถูกต้องก่อนค้นหากลุ่ม'
        });
      }

      const tgRes = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(activeToken)}/getUpdates?limit=50`,
        { signal: AbortSignal.timeout(6000) }
      );
      const tgData = await tgRes.json().catch(() => ({}));

      if (!tgRes.ok || !tgData.ok) {
        return res.status(tgRes.status || 400).json({
          success: false,
          error: tgData.description || 'ไม่สามารถดึงข้อมูลจาก Telegram Bot API ได้'
        });
      }

      const chatsMap = new Map<string, { id: string; title: string; type: string }>();
      const updates = Array.isArray(tgData.result) ? tgData.result : [];
      for (const upd of updates) {
        const chat =
          upd?.message?.chat ||
          upd?.channel_post?.chat ||
          upd?.my_chat_member?.chat ||
          upd?.edited_message?.chat;
        if (chat && chat.id != null) {
          const idStr = String(chat.id);
          chatsMap.set(idStr, {
            id: idStr,
            title:
              chat.title ||
              chat.username ||
              [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
              `Chat ${idStr}`,
            type: chat.type || 'group'
          });
        }
      }

      return res.json({
        success: true,
        groups: Array.from(chatsMap.values())
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'เชื่อมต่อ Telegram API ไม่สำเร็จ';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Send Message to Telegram
  app.post('/api/telegram/send', async (req, res) => {
    try {
      const { botToken, chatId, message, parseMode = 'HTML' } = req.body || {};
      if (typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุข้อความที่ต้องการส่ง' });
      }
      const result = await dispatchTelegramSend({ botToken, chatId, message, parseMode });
      return res.status(result.status).json(result.body);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'ไม่สามารถเชื่อมต่อ Telegram API ได้';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Unified ME GOLD 99.99% Macro Market Data (4H + 1D candles with historical USD/THB)
  app.get('/api/market/megold', async (_req, res) => {
    try {
      const [market, usdThb, fxHistories] = await Promise.all([
        fetchXauUsdMacroData(),
        fetchUsdThbRate(),
        fetchUsdThbMacroHistories()
      ]);

      const candles4H = alignUsdThbToCandles(market.candles4H, fxHistories.fx4H, usdThb.rate);
      const candles1D = alignUsdThbToCandles(market.candles1D, fxHistories.fxDaily, usdThb.rate);

      return res.json({
        success: true,
        purity: '99.99%',
        mode: 'MACRO_TREND_4H_1D',
        bars4HCount: candles4H.length,
        bars1DCount: candles1D.length,
        quote: market.quote,
        usdThb,
        candles4H,
        candles1D,
        fetchedAt: new Date().toISOString()
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'ดึงข้อมูลราคาตลาดไม่สำเร็จ';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Bitkub LUNA_THB 4H Market Data (250+ bars + live ticker)
  app.get('/api/market/bitkub-luna', async (_req, res) => {
    try {
      const { candles, ticker } = await fetchBitkubLuna4HData();
      return res.json({
        success: true,
        exchange: 'Bitkub',
        symbol: 'LUNA_THB',
        timeframe: '4H',
        resolution: 240,
        barsCount: candles.length,
        ticker,
        candles,
        fetchedAt: new Date().toISOString()
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'ไม่สามารถดึงข้อมูล Bitkub LUNA_THB ได้';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Server-Side Cron Scanner for Bitkub LUNA_THB 4H (24/7 Crypto)
  app.all('/api/cron/luna', async (req, res) => {
    try {
      const configuredCronSecret = (process.env.CRON_SECRET || '').trim();
      if (configuredCronSecret) {
        const providedSecret = String(
          req.query.secret ||
            req.headers['x-cron-secret'] ||
            (req.headers.authorization?.startsWith('Bearer ')
              ? req.headers.authorization.slice(7)
              : '') ||
            ''
        ).trim();
        if (providedSecret !== configuredCronSecret) {
          return res.status(401).json({
            success: false,
            error: 'Unauthorized cron request: invalid secret'
          });
        }
      }

      const forceType = String(req.query.force || '').toUpperCase();
      const notifyMode = String(req.query.notify || 'telegram').toLowerCase();
      const { candles, ticker } = await fetchBitkubLuna4HData();

      const evaluation = evaluateBitkubLuna4H({
        candles,
        liveLastPrice: ticker.last,
        lastBuyAlertAt: cronState.lastLunaBuyAlertAt
      });

      // Reset server cooldown lock automatically if price drops below EMA 200
      if (evaluation.ready && evaluation.isBelowEma200 && cronState.lastLunaBuyAlertAt > 0) {
        cronState.lastLunaBuyAlertAt = 0;
      }

      const { envBotToken, envChatId } = getEnvTelegramCredentials();
      const canNotifyTelegram = notifyMode !== 'none' && Boolean(envBotToken && envChatId);

      // Strict Silent Mode: NEVER auto-send unless ALL 4 Major Uptrend Buy conditions pass AND 24h cooldown is inactive
      let dispatchResult: Record<string, unknown> = {
        skipped: true,
        reason: evaluation.cooldownActive
          ? '24h anti-spam cooldown active'
          : 'Silent mode: Major Uptrend Buy conditions not met'
      };
      const shouldSend =
        evaluation.ready && (evaluation.autoAlertReady || forceType === 'BUY');

      if (shouldSend) {
        if (canNotifyTelegram) {
          const msg = formatTelegramLunaMessage({
            evaluation,
            isManualTest: forceType === 'BUY'
          });
          const tgRes = await dispatchTelegramSend({ message: msg, parseMode: 'HTML' });
          dispatchResult = tgRes.body;
          if (tgRes.body.success && forceType !== 'BUY') {
            cronState.lastLunaBuyAlertAt = Date.now();
          }
        } else {
          dispatchResult = {
            skipped: true,
            reason: 'Telegram env credentials not configured'
          };
        }
      }

      return res.status(200).json({
        success: true,
        exchange: 'Bitkub',
        symbol: 'LUNA_THB',
        timeframe: '4H',
        strategyMode: 'SPOT_BUY_ONLY_SINGLE_TP_25_NO_SL',
        silentMode: true,
        barsCount: evaluation.barsCount,
        lastPrice: evaluation.lastPrice,
        trendState: evaluation.trendState,
        trendLabel: evaluation.trendLabel,
        indicators: {
          ema20: evaluation.ema20,
          ema50: evaluation.ema50,
          ema200: evaluation.ema200,
          distanceFromEma200Pct: evaluation.distanceFromEma200Pct,
          rsiPrev: evaluation.rsiPrev,
          rsiCurr: evaluation.rsiCurr,
          volumeRatio: evaluation.volumeRatio
        },
        conditions: {
          priceAboveEma200: evaluation.priceAboveEma200Passed,
          bullishEmaAlign: evaluation.bullishEmaAlignPassed,
          rsiMomentum: evaluation.rsiMomentumPassed,
          volumeSurge: evaluation.volumeSurgePassed
        },
        tradePlan: evaluation.tradePlan,
        signal: evaluation.signal,
        autoAlertReady: evaluation.autoAlertReady,
        cooldownActive: evaluation.cooldownActive,
        cooldownRemainingMs: evaluation.cooldownRemainingMs,
        dispatch: dispatchResult,
        checkedAt: new Date().toISOString()
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Bitkub LUNA cron scan failed';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Vercel-compatible standalone LUNA/THB 4H Cron endpoint (/api/cron-luna & ?test=1)
  app.all('/api/cron-luna', (req, res) => {
    void cronLunaHandler(req, res);
  });

  // API: Server-Side Cron Scanner for ME GOLD 99.99% Macro Trend (4H & 1D) + Weekend Filter + 24H Cooldown
  app.all('/api/cron/scan', async (req, res) => {
    try {
      const configuredCronSecret = (process.env.CRON_SECRET || '').trim();
      if (configuredCronSecret) {
        const providedSecret = String(
          req.query.secret ||
            req.headers['x-cron-secret'] ||
            (req.headers.authorization?.startsWith('Bearer ')
              ? req.headers.authorization.slice(7)
              : '') ||
            ''
        ).trim();
        if (providedSecret !== configuredCronSecret) {
          return res.status(401).json({
            success: false,
            error: 'Unauthorized cron request: invalid secret'
          });
        }
      }

      const thNow = getThailandTimeInfo();
      const forceType = String(req.query.force || '').toUpperCase();

      // Weekend Filter (Asia/Bangkok): Skip Sat all day, Sun all day, Mon before 09:30
      if (thNow.isWeekendClosed && forceType !== 'TEST') {
        return res.status(200).json({
          success: true,
          status: 'WEEKEND_MARKET_CLOSED',
          strategy: 'ME_GOLD_9999_MACRO_4H_1D',
          purity: '99.99%',
          weekendClosed: true,
          reason: thNow.weekendReason,
          thailandTime: `วัน${thNow.dayName} ${thNow.dateKey} ${thNow.timeText} Asia/Bangkok`,
          dispatch: {
            morningReport: { skipped: true, reason: thNow.weekendReason },
            signal: { skipped: true, reason: thNow.weekendReason }
          },
          checkedAt: new Date().toISOString()
        });
      }

      const settings = parseCronSettings(req.query as Record<string, unknown>);
      const notifyMode = String(req.query.notify || 'telegram').toLowerCase();

      const [market, usdThb, fxHistories] = await Promise.all([
        fetchXauUsdMacroData(),
        fetchUsdThbRate(),
        fetchUsdThbMacroHistories()
      ]);

      const candles4H = alignUsdThbToCandles(market.candles4H, fxHistories.fx4H, usdThb.rate);
      const candles1D = alignUsdThbToCandles(market.candles1D, fxHistories.fxDaily, usdThb.rate);

      const evaluation = evaluateMeGoldMacro({
        candles4H,
        candles1D,
        xauUsdPrice: market.quote.bid,
        usdThbRate: usdThb.rate,
        settings,
        lastSignalAlertAt: cronState.lastSignalAlertAt,
        lastSellSignalAlertAt: cronState.lastSellSignalAlertAt
      });

      const { envBotToken, envChatId } = getEnvTelegramCredentials();
      const canNotifyTelegram = notifyMode !== 'none' && Boolean(envBotToken && envChatId);

      let morningReportResult: Record<string, unknown> = { skipped: true };
      let signalResult: Record<string, unknown> = { skipped: true };
      let sellSignalResult: Record<string, unknown> = { skipped: true };
      let status = 'SCANNING_MACRO_4H_1D';

      // 1. Morning Summary Report once per weekday during 09:30 - 09:45 Asia/Bangkok
      const shouldSendMorning =
        !evaluation.isWeekendClosed &&
        ((evaluation.isMorningReportWindow &&
          cronState.lastMorningReportDate !== evaluation.thailandDateKey) ||
          forceType === 'MORNING');

      if (shouldSendMorning && evaluation.ready) {
        if (canNotifyTelegram) {
          const msg = formatTelegramMorningReport({ evaluation, settings });
          const tgRes = await dispatchTelegramSend({ message: msg, parseMode: 'HTML' });
          morningReportResult = tgRes.body;
          if (tgRes.body.success) {
            cronState.lastMorningReportDate = evaluation.thailandDateKey;
            status = 'MORNING_REPORT_SENT';
          }
        } else {
          morningReportResult = {
            skipped: true,
            reason: 'Telegram env credentials not configured'
          };
        }
      }

      // 2. STRONG MACRO BUY Dispatch (with 24H Buy Cooldown & Weekend Guard)
      const shouldSendBuy =
        !evaluation.isWeekendClosed &&
        evaluation.ready &&
        (evaluation.allPassed || forceType === 'BUY');

      if (shouldSendBuy) {
        if (canNotifyTelegram) {
          const msg = formatTelegramMacroSignalMessage({
            evaluation,
            settings,
            isManualTest: forceType === 'BUY'
          });
          const tgRes = await dispatchTelegramSend({ message: msg, parseMode: 'HTML' });
          signalResult = tgRes.body;
          if (tgRes.body.success && forceType !== 'BUY') {
            cronState.lastSignalAlertAt = Date.now();
          }
        }
        status = 'SIGNAL_STRONG_MACRO_BUY';
      }

      // 3. MACRO SELL (1D Overbought RSI >= 78) Dispatch (with independent 24H Sell Cooldown & Weekend Guard)
      const shouldSendSell =
        !evaluation.isWeekendClosed &&
        evaluation.ready &&
        (evaluation.macroSellReady || forceType === 'SELL');

      if (shouldSendSell) {
        if (canNotifyTelegram) {
          const msg = formatTelegramMacroSellMessage({
            evaluation,
            settings,
            isManualTest: forceType === 'SELL'
          });
          const tgRes = await dispatchTelegramSend({ message: msg, parseMode: 'HTML' });
          sellSignalResult = tgRes.body;
          if (tgRes.body.success && forceType !== 'SELL') {
            cronState.lastSellSignalAlertAt = Date.now();
          }
        }
        status = 'SIGNAL_MACRO_SELL_1D_OVERBOUGHT';
      }

      return res.status(200).json({
        success: true,
        status,
        strategy: 'ME_GOLD_9999_MACRO_4H_1D',
        purity: '99.99%',
        weekendClosed: evaluation.isWeekendClosed,
        bars4HCount: evaluation.bars4HCount,
        bars1DCount: evaluation.bars1DCount,
        thailandTime: `วัน${evaluation.thailandDayName} ${evaluation.thailandDateKey} ${evaluation.thailandTimeText} Asia/Bangkok`,
        prices: {
          thaiGoldBaht: evaluation.thaiGoldPrice,
          xauUsd: evaluation.xauUsdPrice,
          usdThb: evaluation.usdThbRate,
          multiplier: settings.multiplier
        },
        indicatorsThb: {
          ema50_1D: evaluation.ema50_1D,
          ema200_1D: evaluation.ema200_1D,
          rsiPrev1D: evaluation.rsiPrev1D,
          rsiCurr1D: evaluation.rsiCurr1D,
          bbUpper1D: evaluation.bbUpper1D,
          ema50_4H: evaluation.ema50_4H,
          ema200_4H: evaluation.ema200_4H,
          rsiPrev4H: evaluation.rsiPrev4H,
          rsiCurr4H: evaluation.rsiCurr4H,
          bbLower4H: evaluation.bbLower4H,
          bbUpper4H: evaluation.bbUpper4H
        },
        tradePlan: evaluation.tradePlan,
        filters: {
          primeTime: evaluation.filters.primeTime.passed,
          macroTrend1D: evaluation.filters.macroTrend1D.passed,
          rsiHook4H: evaluation.filters.rsiHook4H.passed,
          pullbackCooldown4H: evaluation.filters.pullbackCooldown4H.passed,
          overbought1D: evaluation.filters.overbought1D.passed
        },
        signal: evaluation.signal,
        dispatch: {
          morningReport: morningReportResult,
          buySignal: signalResult,
          sellSignal: sellSignalResult
        },
        checkedAt: new Date().toISOString()
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Cron scan failed';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Notification Log History
  app.get('/api/telegram/history', (_req, res) => {
    return res.json({ notifications: notificationLogs });
  });

  // API: Health Check
  app.get('/api/health', (_req, res) => {
    return res.json({
      status: 'online',
      strategy: 'ME GOLD 99.99% Macro Trend Scanner (4H & 1D)',
      instrument: 'XAUUSD * USD/THB * 0.4901 -> Thai Gold 99.99% (THB)',
      targets: 'TP1 +10% | TP2 +20% (No Stop Loss)',
      notifications: 'Telegram Only',
      time: new Date().toISOString()
    });
  });

  return app;
}
