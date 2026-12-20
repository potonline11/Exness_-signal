import crypto from 'node:crypto';

const BITKUB_HISTORY_URL = 'https://api.bitkub.com/tradingview/history';
const TELEGRAM_API_ORIGIN = 'https://api.telegram.org';
const FOUR_HOURS_SEC = 4 * 60 * 60;
const TARGET_CANDLES = 300;
const FETCH_CANDLES = 320;
const SINGLE_TP_MULTIPLIER = 1.25; // +25% Single Take Profit
const EMA200_BUFFER_MULTIPLIER = 1.015; // >= +1.5% above 4H EMA 200
const RSI_MIN_BUY = 55;
const VOLUME_SURGE_MULTIPLIER = 1.2;
const COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24-hour anti-spam cooldown on warm instances

// Warm-instance anti-spam state (resets automatically if price drops below EMA 200)
let lastBuyAlertAt = 0;

/**
 * Format small LUNA/THB prices with clean precision.
 * @param {number} price
 * @returns {string}
 */
export function formatLunaPrice(price) {
  if (!Number.isFinite(price) || price <= 0) return '0.000000';
  if (price >= 1) return price.toFixed(4);
  if (price >= 0.01) return price.toFixed(5);
  return price.toFixed(6);
}

/**
 * Calculate Exponential Moving Average (EMA) series seeded with SMA.
 * @param {number[]} values
 * @param {number} period
 * @returns {(number | null)[]}
 */
export function calculateEMA(values, period) {
  const result = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return result;

  let seedSum = 0;
  for (let i = 0; i < period; i += 1) {
    seedSum += values[i];
  }
  let ema = seedSum / period;
  result[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

/**
 * Calculate Simple Moving Average (SMA) series.
 * @param {number[]} values
 * @param {number} period
 * @returns {(number | null)[]}
 */
export function calculateSMA(values, period) {
  const result = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return result;

  let rolling = 0;
  for (let i = 0; i < values.length; i += 1) {
    rolling += values[i];
    if (i >= period) {
      rolling -= values[i - period];
    }
    if (i >= period - 1) {
      result[i] = rolling / period;
    }
  }
  return result;
}

/**
 * Calculate Wilder's Relative Strength Index (RSI) series.
 * @param {number[]} closes
 * @param {number} [period=14]
 * @returns {(number | null)[]}
 */
export function calculateRSI(closes, period = 14) {
  const result = new Array(closes.length).fill(null);
  if (closes.length <= period || period <= 0) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

/**
 * Fetch 300 closed 4H candles of LUNA_THB from Bitkub TradingView History API.
 * @param {number} [nowSec]
 * @returns {Promise<Array<{time: number, open: number, high: number, low: number, close: number, volume: number}>>}
 */
export async function fetchBitkubLunaClosed4HCandles(nowSec = Math.floor(Date.now() / 1000)) {
  const fromSec = nowSec - FETCH_CANDLES * FOUR_HOURS_SEC;
  const url = `${BITKUB_HISTORY_URL}?symbol=LUNA_THB&resolution=240&from=${fromSec}&to=${nowSec}`;

  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000)
  });

  if (!response.ok) {
    throw new Error(`Bitkub API returned HTTP ${response.status}`);
  }

  const data = await response.json();
  if (!data || data.s !== 'ok' || !Array.isArray(data.t) || data.t.length === 0) {
    throw new Error('Bitkub API returned empty or invalid LUNA_THB 4H history');
  }

  const parsed = [];
  for (let i = 0; i < data.t.length; i += 1) {
    const time = Number(data.t[i]);
    const open = Number(data.o?.[i]);
    const high = Number(data.h?.[i]);
    const low = Number(data.l?.[i]);
    const close = Number(data.c?.[i]);
    const volume = Number(data.v?.[i] ?? 0);

    if (
      Number.isFinite(time) &&
      Number.isFinite(open) &&
      Number.isFinite(high) &&
      Number.isFinite(low) &&
      Number.isFinite(close) &&
      close > 0
    ) {
      parsed.push({
        time,
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0
      });
    }
  }

  parsed.sort((a, b) => a.time - b.time);

  // Exclude the latest candle if its 4H period has not closed yet
  const closedCandles =
    parsed.length > 1 && parsed[parsed.length - 1].time + FOUR_HOURS_SEC > nowSec
      ? parsed.slice(0, -1)
      : parsed;

  return closedCandles.slice(-TARGET_CANDLES);
}

/**
 * Evaluate the Spot Buy-Only Major Uptrend strategy on the latest closed 4H candle.
 * @param {Array<{time: number, open: number, high: number, low: number, close: number, volume: number}>} closedCandles
 */
export function evaluateLunaClosed4H(closedCandles) {
  if (!Array.isArray(closedCandles) || closedCandles.length < 200) {
    throw new Error(`Insufficient closed 4H candles for EMA 200 (received ${closedCandles?.length ?? 0})`);
  }

  const closes = closedCandles.map((c) => c.close);
  const volumes = closedCandles.map((c) => c.volume);

  const ema20Series = calculateEMA(closes, 20);
  const ema50Series = calculateEMA(closes, 50);
  const ema200Series = calculateEMA(closes, 200);
  const rsi14Series = calculateRSI(closes, 14);
  const volSma20Series = calculateSMA(volumes, 20);

  const lastIdx = closedCandles.length - 1;
  const latestCandle = closedCandles[lastIdx];

  const closePrice = latestCandle.close;
  const volume = latestCandle.volume;
  const ema20 = ema20Series[lastIdx];
  const ema50 = ema50Series[lastIdx];
  const ema200 = ema200Series[lastIdx];
  const rsi14 = rsi14Series[lastIdx];
  const volSma20 = volSma20Series[lastIdx];

  if (
    ema20 === null ||
    ema50 === null ||
    ema200 === null ||
    rsi14 === null ||
    volSma20 === null
  ) {
    throw new Error('Unable to compute all required 4H indicators');
  }

  const distanceFromEma200Pct = ema200 > 0 ? ((closePrice - ema200) / ema200) * 100 : 0;
  const volumeRatio = volSma20 > 0 ? volume / volSma20 : 0;

  // Strict 4 Major Uptrend Buy Conditions
  const priceAboveEma200 = closePrice >= ema200 * EMA200_BUFFER_MULTIPLIER;
  const bullishEmaAlign = ema20 > ema50 && ema50 > ema200;
  const rsiMomentum = rsi14 > RSI_MIN_BUY;
  const volumeSurge = volSma20 > 0 && volume > volSma20 * VOLUME_SURGE_MULTIPLIER;

  const isMajorBuy = priceAboveEma200 && bullishEmaAlign && rsiMomentum && volumeSurge;
  const isBelowEma200 = closePrice < ema200;

  const entry = closePrice;
  const tp = entry * SINGLE_TP_MULTIPLIER;

  return {
    barsCount: closedCandles.length,
    closedCandleTime: new Date(latestCandle.time * 1000).toISOString(),
    closedCandleUnix: latestCandle.time,
    price: closePrice,
    volume,
    isBelowEma200,
    isMajorBuy,
    indicators: {
      ema20: Number(ema20.toFixed(8)),
      ema50: Number(ema50.toFixed(8)),
      ema200: Number(ema200.toFixed(8)),
      distanceFromEma200Pct: Number(distanceFromEma200Pct.toFixed(2)),
      rsi14: Number(rsi14.toFixed(2)),
      volumeSma20: Number(volSma20.toFixed(2)),
      volumeRatio: Number(volumeRatio.toFixed(2))
    },
    conditions: {
      priceAboveEma200,
      bullishEmaAlign,
      rsiMomentum,
      volumeSurge
    },
    tradePlan: {
      entry,
      tp,
      tpPct: 25,
      stopLoss: 'ไม่มี SL (ถือ Spot)'
    }
  };
}

/**
 * Format HTML Telegram alert payload for LUNA/THB 4H (Single TP +25%, No SL).
 * @param {ReturnType<typeof evaluateLunaClosed4H>} evaluation
 * @param {boolean} isTest
 * @returns {string}
 */
export function formatTelegramMessage(evaluation, isTest) {
  const { tradePlan, indicators, isMajorBuy } = evaluation;
  const bangkokNow = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date());

  const headerTag = isTest ? ' <i>[TEST]</i>' : '';
  const statusLine = isMajorBuy
    ? 'คำสั่ง: <b>🟢 เข้าซื้อทันที (MAJOR UPTREND SPOT BUY)</b>'
    : 'สถานะ: <b>⏳ ทดสอบระบบ — ปัจจุบันยังไม่ครบเงื่อนไขซื้อ (No Buy Signal)</b>';

  return [
    `🚨 <b>LUNA/THB (4H) — Bitkub Spot Scanner</b>${headerTag}`,
    statusLine,
    `💰 ราคาปิดแท่ง 4H ล่าสุด: <b>${formatLunaPrice(evaluation.price)} THB</b>`,
    `🎯 <b>แผนถือ Spot (TP เดียว +25% · ไม่มี SL):</b>`,
    `• จุดเข้าซื้อ (Entry): <b>${formatLunaPrice(tradePlan.entry)} THB</b>`,
    `• เป้าทำกำไรเดียว (TP +25%): <b>${formatLunaPrice(tradePlan.tp)} THB</b>`,
    `• Stop Loss: <b>ไม่มี SL (ถือ Spot)</b>`,
    `━━━━━━━━━━━━━━━━━━`,
    `📊 EMA 20: <b>${formatLunaPrice(indicators.ema20)}</b> | EMA 50: <b>${formatLunaPrice(indicators.ema50)}</b> | EMA 200: <b>${formatLunaPrice(indicators.ema200)}</b>`,
    `📈 ห่าง EMA 200: <b>${indicators.distanceFromEma200Pct >= 0 ? '+' : ''}${indicators.distanceFromEma200Pct.toFixed(2)}%</b> | RSI (14): <b>${indicators.rsi14.toFixed(2)}</b> | Vol: <b>${indicators.volumeRatio.toFixed(2)}x</b> SMA20`,
    `⏱ <i>${bangkokNow} น. (Asia/Bangkok) · Bitkub 4H Closed Bar</i>`
  ].join('\n');
}

function getTelegramCredentials() {
  const rawToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const rawChatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  const token = rawToken && rawToken !== 'MY_TELEGRAM_BOT_TOKEN' ? rawToken : '';
  const chatId = rawChatId && rawChatId !== 'MY_TELEGRAM_CHAT_ID' ? rawChatId : '';

  const tokenValid = /^[0-9]{5,15}:[A-Za-z0-9_-]{20,80}$/.test(token);
  const chatIdValid = /^-?[0-9]{4,20}$/.test(chatId) || /^@[A-Za-z0-9_]{5,32}$/.test(chatId);

  return { token, chatId, tokenValid, chatIdValid };
}

function timingSafeEquals(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function sendTelegramAlert(message) {
  const { token, chatId, tokenValid, chatIdValid } = getTelegramCredentials();
  if (!token || !chatId) {
    throw new Error('Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID environment variables');
  }
  if (!tokenValid || !chatIdValid) {
    throw new Error('Invalid TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID format');
  }

  let tgRes;
  try {
    tgRes = await fetch(`${TELEGRAM_API_ORIGIN}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    throw new Error('Unable to reach Telegram API (network error or timeout)');
  }

  const tgJson = await tgRes.json().catch(() => null);
  if (!tgRes.ok || !tgJson?.ok) {
    const desc = tgJson?.description || `Telegram API HTTP ${tgRes.status}`;
    throw new Error(`Telegram send failed: ${desc}`);
  }

  return tgJson.result?.message_id ?? null;
}

/**
 * Vercel Serverless Function handler for GET /api/cron-luna
 * Supports ?test=1 to trigger a manual test Telegram alert anytime.
 * @param {any} req
 * @param {any} res
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'HEAD') {
    return res.status(405).json({ status: 'error', error: 'Method not allowed' });
  }

  // Optional CRON_SECRET verification when configured in environment variables
  const configuredSecret = String(process.env.CRON_SECRET || '').trim();
  if (configuredSecret) {
    const authHeader = String(req.headers?.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const provided = String(
      req.query?.secret || req.headers?.['x-cron-secret'] || bearer || ''
    ).trim();

    if (!provided || !timingSafeEquals(provided, configuredSecret)) {
      return res.status(401).json({ status: 'error', error: 'Unauthorized' });
    }
  }

  const testParam = String(req.query?.test ?? '').toLowerCase();
  const isTest = testParam === '1' || testParam === 'true';

  try {
    const closedCandles = await fetchBitkubLunaClosed4HCandles();
    const evaluation = evaluateLunaClosed4H(closedCandles);

    // Reset warm-instance anti-spam cooldown if price resets below EMA 200
    if (evaluation.isBelowEma200) {
      lastBuyAlertAt = 0;
    }

    const nowMs = Date.now();
    const cooldownActive = lastBuyAlertAt > 0 && nowMs - lastBuyAlertAt < COOLDOWN_MS;

    // Strict Silent Mode: Never send Telegram when Major Buy Condition is FALSE (unless ?test=1)
    if (!isTest && !evaluation.isMajorBuy) {
      return res.status(200).json({
        status: 'silent',
        trend: 'no_buy_signal',
        symbol: 'LUNA_THB',
        timeframe: '4H',
        barsCount: evaluation.barsCount,
        closedCandleTime: evaluation.closedCandleTime,
        price: evaluation.price,
        indicators: evaluation.indicators,
        conditions: evaluation.conditions,
        tradePlan: evaluation.tradePlan,
        checkedAt: new Date(nowMs).toISOString()
      });
    }

    // Anti-spam guard for repeated automated cron pings on warm instances
    if (!isTest && cooldownActive) {
      return res.status(200).json({
        status: 'silent',
        trend: 'cooldown_active',
        symbol: 'LUNA_THB',
        timeframe: '4H',
        barsCount: evaluation.barsCount,
        closedCandleTime: evaluation.closedCandleTime,
        price: evaluation.price,
        indicators: evaluation.indicators,
        conditions: evaluation.conditions,
        tradePlan: evaluation.tradePlan,
        cooldownRemainingMs: Math.max(0, COOLDOWN_MS - (nowMs - lastBuyAlertAt)),
        checkedAt: new Date(nowMs).toISOString()
      });
    }

    // Major Buy Condition is TRUE (or manual ?test=1): Send Telegram Alert
    const message = formatTelegramMessage(evaluation, isTest);
    const telegramMessageId = await sendTelegramAlert(message);

    if (!isTest) {
      lastBuyAlertAt = nowMs;
    }

    return res.status(200).json({
      status: 'alert_sent',
      test: isTest,
      symbol: 'LUNA_THB',
      timeframe: '4H',
      barsCount: evaluation.barsCount,
      closedCandleTime: evaluation.closedCandleTime,
      price: evaluation.price,
      indicators: evaluation.indicators,
      conditions: evaluation.conditions,
      tradePlan: evaluation.tradePlan,
      telegramMessageId,
      checkedAt: new Date(nowMs).toISOString()
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected scanner error';
    return res.status(502).json({
      status: 'error',
      error: message,
      checkedAt: new Date().toISOString()
    });
  }
}
