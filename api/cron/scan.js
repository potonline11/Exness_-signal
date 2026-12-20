import crypto from 'node:crypto';

export const DEFAULT_MULTIPLIER_9999 = 0.4901; // 15.244g / 31.1035g for 99.99% Gold Bullion

export const DEFAULT_MEGOLD_SETTINGS = {
  multiplier: DEFAULT_MULTIPLIER_9999,
  primeStartMinutes: 9 * 60 + 30, // 09:30 Asia/Bangkok
  primeEndMinutes: 23 * 60 + 30, // 23:30 Asia/Bangkok
  emaFastPeriod: 50,
  emaSlowPeriod: 200,
  rsiPeriod: 14,
  rsiBuyMax: 40, // 4H RSI pullback <= 40 then hook up
  rsiSellMin1D: 78, // 1D Overbought Macro Sell >= 78
  bbPeriod: 20,
  bbStdDev: 2,
  cooldownHours: 24
};

const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

// Warm-instance server state
export const notificationLogs = [];

const cronState = {
  lastSignalAlertAt: 0,
  lastSellSignalAlertAt: 0,
  lastMorningReportDate: ''
};

let cachedUsdThb = {
  rate: 34.25,
  source: 'Cached Reference Rate',
  updatedAt: 0
};

let cachedFxDailyHistory = [];
let cachedFxDailyAt = 0;

let cachedFx4HHistory = [];
let cachedFx4HAt = 0;

/**
 * Redact Telegram bot tokens and format clean error messages.
 * @param {unknown} err
 * @param {string} [fallback]
 * @returns {string}
 */
export function sanitizeErrorMessage(err, fallback = 'Unknown server error') {
  let raw = '';
  if (err instanceof Error) {
    const cause = /** @type {{ code?: string, message?: string } | undefined} */ (err.cause);
    const causeText = cause?.code || cause?.message;
    raw =
      causeText && !err.message.includes(causeText)
        ? `${err.name}: ${err.message} (${causeText})`
        : err.message || err.name;
  } else if (typeof err === 'string') {
    raw = err;
  } else {
    raw = fallback;
  }

  const cleaned = raw
    .replace(/\/bot[0-9]+:[A-Za-z0-9_-]+/gi, '/bot[REDACTED]')
    .replace(/bot[0-9]+:[A-Za-z0-9_-]+/gi, 'bot[REDACTED]')
    .trim();
  return cleaned || fallback;
}

export function getEnvTelegramCredentials() {
  const rawToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const rawChatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  const envBotToken = rawToken && rawToken !== 'MY_TELEGRAM_BOT_TOKEN' ? rawToken : '';
  const envChatId = rawChatId && rawChatId !== 'MY_TELEGRAM_CHAT_ID' ? rawChatId : '';
  return { envBotToken, envChatId };
}

export function isValidTelegramTokenFormat(token) {
  return /^[0-9]{5,15}:[A-Za-z0-9_-]{20,80}$/.test(token);
}

export function isValidChatIdFormat(chatId) {
  return /^-?[0-9]{4,20}$/.test(chatId) || /^@[A-Za-z0-9_]{5,32}$/.test(chatId);
}

/**
 * Safely read query + body parameters on both Vercel Serverless & Express.
 * @param {any} req
 * @returns {Record<string, unknown>}
 */
export function getMergedRequestParams(req) {
  let bodyObj = {};
  if (req?.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    bodyObj = req.body;
  } else if (typeof req?.body === 'string' && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        bodyObj = parsed;
      }
    } catch {
      // Ignore unparseable string body here
    }
  }

  const queryObj = req?.query && typeof req.query === 'object' ? req.query : {};
  return { ...bodyObj, ...queryObj };
}

/**
 * Verify optional CRON_SECRET with constant-time comparison.
 * @param {any} req
 * @returns {boolean}
 */
export function verifyCronSecret(req) {
  const configuredCronSecret = String(process.env.CRON_SECRET || '').trim();
  if (!configuredCronSecret) return true;

  const params = getMergedRequestParams(req);
  const authHeader = String(req?.headers?.authorization || '');
  const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const providedSecret = String(
    params.secret || req?.headers?.['x-cron-secret'] || bearerSecret || ''
  ).trim();

  if (!providedSecret) return false;
  const bufA = Buffer.from(providedSecret);
  const bufB = Buffer.from(configuredCronSecret);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Send message to Telegram Bot API cleanly without leaking secrets.
 * @param {{ botToken?: string, chatId?: string, message: string, parseMode?: string }} params
 */
export async function dispatchTelegramSend(params) {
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

  let response;
  try {
    response = await fetch(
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
  } catch (err) {
    return {
      status: 502,
      body: {
        success: false,
        error: `เชื่อมต่อ Telegram API ไม่สำเร็จ: ${sanitizeErrorMessage(err, 'Network timeout')}`
      }
    };
  }

  const data = await response.json().catch(() => ({}));
  const isSuccess = Boolean(response.ok && data?.ok);

  notificationLogs.unshift({
    id: 'tg_msg_' + Date.now(),
    timestamp: new Date().toISOString(),
    message: safeMessage,
    success: isSuccess,
    target: isSuccess
      ? `Telegram (${usedSource === 'env_secrets' ? 'Env Secrets' : 'Settings'}) -> ${activeChatId}`
      : `Telegram Error: ${data?.description || response.statusText}`
  });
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

// ============================================================================
// Thailand Time & ME GOLD 99.99% Indicators (Pure JS ESM — Zero src/ imports)
// ============================================================================

export function getThailandTimeInfo(nowMs = Date.now()) {
  const thMs = nowMs + 7 * 60 * 60 * 1000;
  const d = new Date(thMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const dayOfWeek = d.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const second = d.getUTCSeconds();

  const totalMinutes = hour * 60 + minute;
  const dateKey = `${year}-${month}-${day}`;
  const timeText = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  const hmText = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const dayName = THAI_WEEKDAYS[dayOfWeek] || '';

  const isSaturday = dayOfWeek === 6;
  const isSunday = dayOfWeek === 0;
  const isMondayBeforeOpen = dayOfWeek === 1 && totalMinutes < 9 * 60 + 30;
  const isWeekendClosed = isSaturday || isSunday || isMondayBeforeOpen;

  let weekendReason = '';
  if (isSaturday) {
    weekendReason = 'วันเสาร์ — ตลาดทองคำโลกปิดทำการตลอดวัน';
  } else if (isSunday) {
    weekendReason = 'วันอาทิตย์ — ตลาดทองคำโลกปิดทำการตลอดวัน';
  } else if (isMondayBeforeOpen) {
    weekendReason = 'วันจันทร์ก่อน 09:30 น. — รอตลาดเปิดช่วง Prime Time (Asia/Bangkok)';
  }

  return {
    dateKey,
    timeText,
    hmText,
    dayOfWeek,
    dayName,
    hour,
    minute,
    totalMinutes,
    isWeekendClosed,
    weekendReason,
    isMorningReportWindow:
      !isWeekendClosed && totalMinutes >= 9 * 60 + 30 && totalMinutes <= 9 * 60 + 45
  };
}

function formatMinutesToHHMM(totalMinutes) {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatThaiCurrency(amount) {
  return Math.round(amount).toLocaleString('th-TH');
}

function calculateMeGoldBahtPrice(xauUsdPrice, usdThbRate, multiplier = DEFAULT_MULTIPLIER_9999) {
  if (!Number.isFinite(xauUsdPrice) || !Number.isFinite(usdThbRate) || !Number.isFinite(multiplier)) {
    return 0;
  }
  if (xauUsdPrice <= 0 || usdThbRate <= 0 || multiplier <= 0) return 0;
  return Number((xauUsdPrice * usdThbRate * multiplier).toFixed(2));
}

function buildThaiGoldCandles(xauCandles, liveXauUsd, liveUsdThb, multiplier) {
  if (!xauCandles.length || liveUsdThb <= 0 || multiplier <= 0) return [];
  const lastIdx = xauCandles.length - 1;

  return xauCandles.map((c, idx) => {
    const fx =
      idx === lastIdx
        ? liveUsdThb
        : typeof c.usdThb === 'number' && c.usdThb > 20 && c.usdThb < 60
        ? c.usdThb
        : liveUsdThb;

    const factor = fx * multiplier;
    const open = Number((c.open * factor).toFixed(2));
    const closeXau = idx === lastIdx && liveXauUsd > 0 ? liveXauUsd : c.close;
    const close = Number((closeXau * factor).toFixed(2));
    const rawHigh = Number((c.high * factor).toFixed(2));
    const rawLow = Number((c.low * factor).toFixed(2));

    return {
      time: c.time,
      open,
      high: Math.max(rawHigh, open, close),
      low: Math.min(rawLow, open, close),
      close,
      volume: c.volume,
      usdThb: fx
    };
  });
}

function calculateMacroTradePlan(thaiGoldPrice) {
  if (!Number.isFinite(thaiGoldPrice) || thaiGoldPrice <= 0) {
    return { tp1Baht: 0, tp2Baht: 0, tp1DiffBaht: 0, tp2DiffBaht: 0 };
  }
  const currentRounded = Math.round(thaiGoldPrice);
  const tp1Baht = Number((thaiGoldPrice * 1.1).toFixed(2));
  const tp2Baht = Number((thaiGoldPrice * 1.2).toFixed(2));
  return {
    tp1Baht,
    tp2Baht,
    tp1DiffBaht: Math.max(1, Math.round(tp1Baht) - currentRounded),
    tp2DiffBaht: Math.max(1, Math.round(tp2Baht) - currentRounded)
  };
}

function computeEmaSeries(closes, period) {
  const result = new Array(closes.length).fill(null);
  if (closes.length < period || period < 1) return result;
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += closes[i];
  let prevEma = sum / period;
  result[period - 1] = prevEma;
  const k = 2 / (period + 1);
  for (let i = period; i < closes.length; i += 1) {
    prevEma = closes[i] * k + prevEma * (1 - k);
    result[i] = prevEma;
  }
  return result;
}

function computeRsiSeries(closes, period = 14) {
  const result = new Array(closes.length).fill(null);
  if (closes.length <= period || period < 1) return result;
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

function computeBollingerSeries(closes, period = 20, stdDevMult = 2) {
  const result = closes.map(() => ({ upper: null, middle: null, lower: null }));
  if (closes.length < period || period < 2) return result;
  for (let i = period - 1; i < closes.length; i += 1) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j += 1) sum += closes[j];
    const mean = sum / period;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const d = closes[j] - mean;
      variance += d * d;
    }
    const stdDev = Math.sqrt(variance / period);
    result[i] = {
      upper: mean + stdDevMult * stdDev,
      middle: mean,
      lower: mean - stdDevMult * stdDev
    };
  }
  return result;
}

function evaluateMeGoldMacro({
  candles4H,
  candles1D,
  xauUsdPrice,
  usdThbRate,
  settings,
  lastSignalAlertAt,
  lastSellSignalAlertAt = 0,
  nowMs = Date.now()
}) {
  const thTime = getThailandTimeInfo(nowMs);
  const liveXau =
    xauUsdPrice > 0
      ? xauUsdPrice
      : candles4H.length > 0
      ? candles4H[candles4H.length - 1].close
      : 0;

  const thaiCandles4H = buildThaiGoldCandles(candles4H, liveXau, usdThbRate, settings.multiplier);
  const thaiCandles1D = buildThaiGoldCandles(candles1D, liveXau, usdThbRate, settings.multiplier);

  const closes4H = thaiCandles4H.map((c) => c.close);
  const closes1D = thaiCandles1D.map((c) => c.close);

  const series4H = {
    ema50: computeEmaSeries(closes4H, settings.emaFastPeriod),
    ema200: computeEmaSeries(closes4H, settings.emaSlowPeriod),
    rsi: computeRsiSeries(closes4H, settings.rsiPeriod),
    bb: computeBollingerSeries(closes4H, settings.bbPeriod, settings.bbStdDev)
  };
  const series1D = {
    ema50: computeEmaSeries(closes1D, settings.emaFastPeriod),
    ema200: computeEmaSeries(closes1D, settings.emaSlowPeriod),
    rsi: computeRsiSeries(closes1D, settings.rsiPeriod),
    bb: computeBollingerSeries(closes1D, settings.bbPeriod, settings.bbStdDev)
  };

  const n4H = thaiCandles4H.length;
  const n1D = thaiCandles1D.length;
  const thaiGoldPrice = calculateMeGoldBahtPrice(liveXau, usdThbRate, settings.multiplier);
  const tradePlan = calculateMacroTradePlan(thaiGoldPrice);

  const cooldownMs = Math.max(0, settings.cooldownHours) * 60 * 60 * 1000;
  const cooldownActive = lastSignalAlertAt > 0 && nowMs - lastSignalAlertAt < cooldownMs;
  const sellCooldownActive =
    lastSellSignalAlertAt > 0 && nowMs - lastSellSignalAlertAt < cooldownMs;

  const inPrimeWindow =
    !thTime.isWeekendClosed &&
    (settings.primeStartMinutes <= settings.primeEndMinutes
      ? thTime.totalMinutes >= settings.primeStartMinutes &&
        thTime.totalMinutes <= settings.primeEndMinutes
      : thTime.totalMinutes >= settings.primeStartMinutes ||
        thTime.totalMinutes <= settings.primeEndMinutes);

  const hasEnough1D =
    n1D >= Math.max(settings.emaSlowPeriod + 1, 201) &&
    series1D.ema200[n1D - 1] !== null &&
    series1D.ema50[n1D - 1] !== null &&
    series1D.rsi[n1D - 1] !== null &&
    series1D.rsi[n1D - 2] !== null &&
    series1D.bb[n1D - 1].upper !== null;

  const hasEnough4H =
    n4H >= Math.max(settings.emaSlowPeriod + 1, 201) &&
    series4H.ema50[n4H - 1] !== null &&
    series4H.ema200[n4H - 1] !== null &&
    series4H.rsi[n4H - 1] !== null &&
    series4H.rsi[n4H - 2] !== null &&
    series4H.bb[n4H - 1].lower !== null &&
    series4H.bb[n4H - 1].upper !== null;

  if (!hasEnough1D || !hasEnough4H) {
    return {
      ready: false,
      bars4HCount: n4H,
      bars1DCount: n1D,
      thailandDateKey: thTime.dateKey,
      thailandTimeText: thTime.timeText,
      thailandDayName: thTime.dayName,
      isWeekendClosed: thTime.isWeekendClosed,
      weekendReason: thTime.weekendReason,
      isMorningReportWindow: thTime.isMorningReportWindow,
      xauUsdPrice: liveXau,
      usdThbRate,
      thaiGoldPrice,
      ema50_1D: 0,
      ema200_1D: 0,
      rsiPrev1D: 50,
      rsiCurr1D: 50,
      bbUpper1D: 0,
      rsiHookDown1D: false,
      breakUpperBB1D: false,
      ema50_4H: 0,
      ema200_4H: 0,
      rsiPrev4H: 50,
      rsiCurr4H: 50,
      bbUpper4H: 0,
      bbLower4H: 0,
      tradePlan,
      filters: {
        primeTime: { passed: inPrimeWindow },
        macroTrend1D: { passed: false },
        rsiHook4H: { passed: false },
        pullbackCooldown4H: { passed: false },
        overbought1D: { passed: false }
      },
      allPassed: false,
      macroSellReady: false,
      signal: 'NONE'
    };
  }

  const currBar4H = thaiCandles4H[n4H - 1];
  const currBar1D = thaiCandles1D[n1D - 1];

  const ema50_1D = Number(series1D.ema50[n1D - 1].toFixed(2));
  const ema200_1D = Number(series1D.ema200[n1D - 1].toFixed(2));
  const rsiCurr1D = Number(series1D.rsi[n1D - 1].toFixed(2));
  const rsiPrev1D = Number(series1D.rsi[n1D - 2].toFixed(2));
  const bbUpper1D = Number(series1D.bb[n1D - 1].upper.toFixed(2));

  const ema50_4H = Number(series4H.ema50[n4H - 1].toFixed(2));
  const ema200_4H = Number(series4H.ema200[n4H - 1].toFixed(2));
  const rsiCurr4H = Number(series4H.rsi[n4H - 1].toFixed(2));
  const rsiPrev4H = Number(series4H.rsi[n4H - 2].toFixed(2));
  const bbUpper4H = Number(series4H.bb[n4H - 1].upper.toFixed(2));
  const bbLower4H = Number(series4H.bb[n4H - 1].lower.toFixed(2));

  const macroTrend1DPassed = thaiGoldPrice > ema200_1D && ema50_1D > ema200_1D;
  const rsiHook4HPassed = rsiPrev4H <= settings.rsiBuyMax && rsiCurr4H > rsiPrev4H;
  const nearEma50_4H = currBar4H.low <= ema50_4H * 1.005 || thaiGoldPrice <= ema50_4H * 1.005;
  const nearLowerBB_4H = currBar4H.low <= bbLower4H * 1.003 || thaiGoldPrice <= bbLower4H * 1.003;
  const pullbackPassed = !cooldownActive && (nearEma50_4H || nearLowerBB_4H);

  const isOverbought1D = rsiCurr1D >= settings.rsiSellMin1D || rsiPrev1D >= settings.rsiSellMin1D;
  const rsiHookDown1D = rsiCurr1D < rsiPrev1D;
  const breakUpperBB1D = currBar1D.high >= bbUpper1D || thaiGoldPrice >= bbUpper1D;
  const macroSellConditionMet = isOverbought1D && (rsiHookDown1D || breakUpperBB1D);
  const macroSellReady =
    !thTime.isWeekendClosed && inPrimeWindow && !sellCooldownActive && macroSellConditionMet;

  const strongBuyReady =
    !thTime.isWeekendClosed &&
    inPrimeWindow &&
    macroTrend1DPassed &&
    rsiHook4HPassed &&
    pullbackPassed &&
    !cooldownActive;

  let signal = 'NONE';
  if (macroSellReady) signal = 'MACRO_SELL';
  else if (strongBuyReady) signal = 'STRONG_MACRO_BUY';

  return {
    ready: true,
    bars4HCount: n4H,
    bars1DCount: n1D,
    thailandDateKey: thTime.dateKey,
    thailandTimeText: thTime.timeText,
    thailandDayName: thTime.dayName,
    isWeekendClosed: thTime.isWeekendClosed,
    weekendReason: thTime.weekendReason,
    isMorningReportWindow: thTime.isMorningReportWindow,
    xauUsdPrice: liveXau,
    usdThbRate,
    thaiGoldPrice,
    ema50_1D,
    ema200_1D,
    rsiPrev1D,
    rsiCurr1D,
    bbUpper1D,
    rsiHookDown1D,
    breakUpperBB1D,
    ema50_4H,
    ema200_4H,
    rsiPrev4H,
    rsiCurr4H,
    bbUpper4H,
    bbLower4H,
    tradePlan,
    filters: {
      primeTime: { passed: inPrimeWindow },
      macroTrend1D: { passed: macroTrend1DPassed },
      rsiHook4H: { passed: rsiHook4HPassed },
      pullbackCooldown4H: { passed: pullbackPassed },
      overbought1D: { passed: macroSellConditionMet && !sellCooldownActive }
    },
    allPassed: strongBuyReady,
    macroSellReady,
    signal
  };
}

function formatTelegramTradePlanLines(evaluation) {
  const { tradePlan } = evaluation;
  const tp1Gain = Math.abs(Math.round(tradePlan.tp1DiffBaht));
  const tp2Gain = Math.abs(Math.round(tradePlan.tp2DiffBaht));
  return [
    `🎯 <b>แผนถือรอรอบใหญ่ทำกำไรใน ME GOLD 99.99%:</b>`,
    `• เป้าขายทำกำไร 1 (+10%): <b>${formatThaiCurrency(tradePlan.tp1Baht)} บาท</b> (+${tp1Gain.toLocaleString('th-TH')} บาท)`,
    `• เป้าขายทำกำไร 2 (+20%): <b>${formatThaiCurrency(tradePlan.tp2Baht)} บาท</b> (+${tp2Gain.toLocaleString('th-TH')} บาท)`
  ];
}

function formatTelegramMacroSignalMessage({ evaluation, settings, isManualTest = false }) {
  return [
    `🟢 <b>ME GOLD 99.99% Macro Scanner — STRONG MACRO BUY</b>` +
      (isManualTest ? ' <i>[ทดสอบ]</i>' : ''),
    `━━━━━━━━━━━━━━━━━━`,
    `🏅 <b>ราคาทองคำแท่ง 99.99% ประมาณ:</b> <b>${formatThaiCurrency(evaluation.thaiGoldPrice)} บาท</b>`,
    `💵 <b>XAUUSD Spot:</b> $${evaluation.xauUsdPrice.toFixed(2)}`,
    `💱 <b>USD/THB:</b> ${evaluation.usdThbRate.toFixed(3)} บาท (ตัวคูณ ${settings.multiplier})`,
    `━━━━━━━━━━━━━━━━━━`,
    `📊 <b>ตัวกรองเทรนด์มหภาค (1D + 4H กราฟบาท 99.99%):</b>`,
    `• เทรนด์รายวัน 1D: ${evaluation.filters.macroTrend1D.passed ? 'PASS' : 'BLOCK'} (EMA50 ${formatThaiCurrency(evaluation.ema50_1D)} / EMA200 ${formatThaiCurrency(evaluation.ema200_1D)} บ.)`,
    `• จังหวะย่อ 4H RSI (14): ${evaluation.rsiPrev4H.toFixed(1)} → ${evaluation.rsiCurr4H.toFixed(1)} (เกณฑ์ ≤ ${settings.rsiBuyMax} หักขึ้น)`,
    `• โซนแนวรับ 4H: EMA50 ${formatThaiCurrency(evaluation.ema50_4H)} บ. | BB ล่าง ${formatThaiCurrency(evaluation.bbLower4H)} บ.`,
    `━━━━━━━━━━━━━━━━━━`,
    ...formatTelegramTradePlanLines(evaluation),
    `━━━━━━━━━━━━━━━━━━`,
    `⏳ <i>ระบบเริ่ม Cooldown ${settings.cooldownHours} ชั่วโมงหลังแจ้งเตือนนี้</i>`
  ].join('\n');
}

function formatTelegramMacroSellMessage({ evaluation, settings, isManualTest = false }) {
  const triggerReasons = [];
  if (evaluation.rsiHookDown1D) triggerReasons.push('RSI รายวันหักหัวลง');
  if (evaluation.breakUpperBB1D) triggerReasons.push('ราคาทะลุกรอบบน BB (1D)');
  const triggerText =
    triggerReasons.length > 0 ? triggerReasons.join(' + ') : 'เฝ้าระวังโซน Overbought 1D';

  return [
    `🔴 <b>สัญญาณขายทำกำไรรอบใหญ่ (ME GOLD 99.99% - 1D Overbought)</b>` +
      (isManualTest ? ' <i>[ทดสอบ]</i>' : ''),
    `━━━━━━━━━━━━━━━━━━`,
    `🏅 <b>ราคาทองคำแท่ง 99.99% ประมาณ:</b> <b>${formatThaiCurrency(evaluation.thaiGoldPrice)} บาท</b>`,
    `💵 <b>XAUUSD Spot:</b> $${evaluation.xauUsdPrice.toFixed(2)}`,
    `💱 <b>USD/THB:</b> ${evaluation.usdThbRate.toFixed(3)} บาท (ตัวคูณ ${settings.multiplier})`,
    `━━━━━━━━━━━━━━━━━━`,
    `📉 <b>สถานะ Overbought ระดับรายวัน (1D):</b>`,
    `• <b>RSI (14) รายวัน (1D):</b> <b>${evaluation.rsiPrev1D.toFixed(1)} → ${evaluation.rsiCurr1D.toFixed(1)}</b> (เกณฑ์ ≥ ${settings.rsiSellMin1D})`,
    `• <b>กรอบบน Bollinger Bands (1D):</b> ${formatThaiCurrency(evaluation.bbUpper1D)} บาท`,
    `• <b>เงื่อนไขชะลอตัว:</b> ${triggerText}`,
    `━━━━━━━━━━━━━━━━━━`,
    `👉 <b>ตลาดเข้าเขตซื้อมากเกินขีดสุดระดับรายวัน พิจารณาทยอยขายล็อกกำไรในแอป ME GOLD (50% - 100% ของพอร์ต)</b>`,
    `━━━━━━━━━━━━━━━━━━`,
    `⏳ <i>ระบบเริ่ม Cooldown ฝั่งขาย ${settings.cooldownHours} ชั่วโมงหลังแจ้งเตือนนี้</i>`
  ].join('\n');
}

function formatTelegramMorningReport({ evaluation, settings }) {
  return [
    `☀️ <b>ME GOLD 99.99% Macro Scanner — รายงานสรุปรอบเช้า (4H & 1D)</b>`,
    `🗓 วัน${evaluation.thailandDayName}ที่ ${evaluation.thailandDateKey} เวลา ${evaluation.thailandTimeText} น. (Asia/Bangkok)`,
    `━━━━━━━━━━━━━━━━━━`,
    `🏅 <b>ราคาทองคำแท่ง 99.99% ประมาณ:</b> <b>${formatThaiCurrency(evaluation.thaiGoldPrice)} บาท</b>`,
    `💵 <b>XAUUSD Spot:</b> $${evaluation.xauUsdPrice.toFixed(2)}`,
    `💱 <b>USD/THB:</b> ${evaluation.usdThbRate.toFixed(3)} บาท (ตัวคูณ ${settings.multiplier})`,
    `━━━━━━━━━━━━━━━━━━`,
    `🧭 <b>โครงสร้างเทรนด์มหภาค (กราฟบาท 99.99%):</b>`,
    `• เทรนด์รายวัน 1D: ${evaluation.filters.macroTrend1D.passed ? 'PASS (ขาขึ้นแข็งแกร่ง)' : 'BLOCK (ยังไม่เข้าขาขึ้นใหญ่)'}`,
    `• 1D EMA 50: ${formatThaiCurrency(evaluation.ema50_1D)} บ. | EMA 200: ${formatThaiCurrency(evaluation.ema200_1D)} บ.`,
    `• 1D RSI (14) Overbought: ${evaluation.rsiPrev1D.toFixed(1)} → ${evaluation.rsiCurr1D.toFixed(1)} (เกณฑ์ขาย ≥ ${settings.rsiSellMin1D})`,
    `• 4H RSI (14): ${evaluation.rsiPrev4H.toFixed(1)} → ${evaluation.rsiCurr4H.toFixed(1)}`,
    `• 4H EMA 50: ${formatThaiCurrency(evaluation.ema50_4H)} บ. | BB ล่าง: ${formatThaiCurrency(evaluation.bbLower4H)} บ.`,
    `━━━━━━━━━━━━━━━━━━`,
    ...formatTelegramTradePlanLines(evaluation),
    `━━━━━━━━━━━━━━━━━━`,
    `✅ <i>ระบบสแกนเทรนด์ใหญ่ทำงานช่วง ${formatMinutesToHHMM(settings.primeStartMinutes)} - ${formatMinutesToHHMM(settings.primeEndMinutes)} น. (จันทร์–ศุกร์)</i>`
  ].join('\n');
}

// ============================================================================
// External Market Data Fetchers (Swissquote / Binance / Yahoo / ExchangeRate)
// ============================================================================

export async function fetchUsdThbRate(diagnostics) {
  const now = Date.now();
  if (cachedUsdThb.updatedAt > 0 && now - cachedUsdThb.updatedAt < 55_000) {
    diagnostics?.push({ provider: `USD/THB Cache (${cachedUsdThb.source})`, ok: true, durationMs: 0 });
    return cachedUsdThb;
  }

  // Provider 1: Yahoo Finance THB=X
  {
    const started = Date.now();
    try {
      const res = await fetch(
        'https://query1.finance.yahoo.com/v8/finance/chart/THB=X?interval=5m&range=1d',
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(4500) }
      );
      if (res.ok) {
        const data = await res.json().catch(() => null);
        const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
        if (typeof price === 'number' && price > 20 && price < 60) {
          cachedUsdThb = {
            rate: Number(price.toFixed(4)),
            source: 'Yahoo Finance FX (USD/THB)',
            updatedAt: now
          };
          diagnostics?.push({
            provider: 'Yahoo Finance FX (THB=X)',
            ok: true,
            httpStatus: res.status,
            durationMs: Date.now() - started
          });
          return cachedUsdThb;
        }
        diagnostics?.push({
          provider: 'Yahoo Finance FX (THB=X)',
          ok: false,
          httpStatus: res.status,
          error: 'Invalid or out-of-range USD/THB price payload',
          durationMs: Date.now() - started
        });
      } else {
        diagnostics?.push({
          provider: 'Yahoo Finance FX (THB=X)',
          ok: false,
          httpStatus: res.status,
          error: `HTTP ${res.status}`,
          durationMs: Date.now() - started
        });
      }
    } catch (err) {
      diagnostics?.push({
        provider: 'Yahoo Finance FX (THB=X)',
        ok: false,
        error: sanitizeErrorMessage(err),
        durationMs: Date.now() - started
      });
    }
  }

  // Provider 2: Open ExchangeRate API
  {
    const started = Date.now();
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD', {
        signal: AbortSignal.timeout(4500)
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        const rate = data?.rates?.THB;
        if (typeof rate === 'number' && rate > 20 && rate < 60) {
          cachedUsdThb = {
            rate: Number(rate.toFixed(4)),
            source: 'Open ER-API (USD/THB)',
            updatedAt: now
          };
          diagnostics?.push({
            provider: 'Open ExchangeRate API (open.er-api.com)',
            ok: true,
            httpStatus: res.status,
            durationMs: Date.now() - started
          });
          return cachedUsdThb;
        }
        diagnostics?.push({
          provider: 'Open ExchangeRate API (open.er-api.com)',
          ok: false,
          httpStatus: res.status,
          error: 'Invalid or missing THB rate in response',
          durationMs: Date.now() - started
        });
      } else {
        diagnostics?.push({
          provider: 'Open ExchangeRate API (open.er-api.com)',
          ok: false,
          httpStatus: res.status,
          error: `HTTP ${res.status}`,
          durationMs: Date.now() - started
        });
      }
    } catch (err) {
      diagnostics?.push({
        provider: 'Open ExchangeRate API (open.er-api.com)',
        ok: false,
        error: sanitizeErrorMessage(err),
        durationMs: Date.now() - started
      });
    }
  }

  // Provider 3: Frankfurter ECB
  {
    const started = Date.now();
    try {
      const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=THB', {
        signal: AbortSignal.timeout(4500)
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        const rate = data?.rates?.THB;
        if (typeof rate === 'number' && rate > 20 && rate < 60) {
          cachedUsdThb = {
            rate: Number(rate.toFixed(4)),
            source: 'Frankfurter ECB (USD/THB)',
            updatedAt: now
          };
          diagnostics?.push({
            provider: 'Frankfurter ECB FX',
            ok: true,
            httpStatus: res.status,
            durationMs: Date.now() - started
          });
          return cachedUsdThb;
        }
        diagnostics?.push({
          provider: 'Frankfurter ECB FX',
          ok: false,
          httpStatus: res.status,
          error: 'Invalid or missing THB rate in response',
          durationMs: Date.now() - started
        });
      } else {
        diagnostics?.push({
          provider: 'Frankfurter ECB FX',
          ok: false,
          httpStatus: res.status,
          error: `HTTP ${res.status}`,
          durationMs: Date.now() - started
        });
      }
    } catch (err) {
      diagnostics?.push({
        provider: 'Frankfurter ECB FX',
        ok: false,
        error: sanitizeErrorMessage(err),
        durationMs: Date.now() - started
      });
    }
  }

  diagnostics?.push({
    provider: 'USD/THB Fallback Reference Rate',
    ok: false,
    error: `All live ExchangeRate providers failed; using fallback rate ${cachedUsdThb.rate}`,
    durationMs: 0
  });
  return cachedUsdThb;
}

async function fetchYahooFxSeries(interval, range, diagnostics) {
  const started = Date.now();
  const label = `Yahoo Finance FX History (THB=X ${interval}/${range})`;
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/THB=X?interval=${interval}&range=${range}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5500) }
    );
    if (!res.ok) {
      diagnostics?.push({
        provider: label,
        ok: false,
        httpStatus: res.status,
        error: `HTTP ${res.status}`,
        durationMs: Date.now() - started
      });
      return [];
    }
    const data = await res.json().catch(() => null);
    const result = data?.chart?.result?.[0];
    const timestamps = result?.timestamp || [];
    const closes = result?.indicators?.quote?.[0]?.close || [];
    const points = [];
    for (let i = 0; i < timestamps.length; i += 1) {
      const rate = closes[i];
      if (typeof rate === 'number' && rate > 20 && rate < 60) {
        points.push({ time: timestamps[i] * 1000, rate: Number(rate.toFixed(4)) });
      }
    }
    diagnostics?.push({
      provider: label,
      ok: points.length > 0,
      httpStatus: res.status,
      error: points.length === 0 ? 'Empty FX series returned' : undefined,
      durationMs: Date.now() - started
    });
    return points;
  } catch (err) {
    diagnostics?.push({
      provider: label,
      ok: false,
      error: sanitizeErrorMessage(err),
      durationMs: Date.now() - started
    });
    return [];
  }
}

export async function fetchUsdThbMacroHistories(diagnostics) {
  const now = Date.now();
  const tasks = [];

  if (cachedFxDailyHistory.length === 0 || now - cachedFxDailyAt > 30 * 60_000) {
    tasks.push(
      fetchYahooFxSeries('1d', '2y', diagnostics).then((pts) => {
        if (pts.length > 0) {
          cachedFxDailyHistory = pts;
          cachedFxDailyAt = now;
        }
      })
    );
  }

  if (cachedFx4HHistory.length === 0 || now - cachedFx4HAt > 10 * 60_000) {
    tasks.push(
      fetchYahooFxSeries('1h', '3mo', diagnostics).then((pts) => {
        if (pts.length > 0) {
          cachedFx4HHistory = pts;
          cachedFx4HAt = now;
        }
      })
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }

  return {
    fxDaily: cachedFxDailyHistory,
    fx4H: cachedFx4HHistory.length > 0 ? cachedFx4HHistory : cachedFxDailyHistory
  };
}

export function alignUsdThbToCandles(candles, fxHistory, liveRate) {
  if (!candles.length) return candles;
  if (!fxHistory.length) {
    return candles.map((c) => ({ ...c, usdThb: liveRate }));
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
      fxIdx += 1;
    }
    return { ...c, usdThb: lastKnownFx };
  });
}

async function fetchLiveSpotQuote(diagnostics) {
  // Provider 1: Swissquote Live Spot XAU/USD
  {
    const started = Date.now();
    try {
      const res = await fetch(
        'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD',
        { signal: AbortSignal.timeout(4000) }
      );
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (Array.isArray(data) && data.length > 0) {
          for (const serverEntry of data) {
            const profiles = serverEntry?.spreadProfilePrices;
            if (Array.isArray(profiles) && profiles.length > 0) {
              const elite =
                profiles.find((p) => p?.spreadProfile === 'elite') ||
                profiles.find((p) => p?.spreadProfile === 'prime') ||
                profiles[0];
              if (elite && typeof elite.bid === 'number' && typeof elite.ask === 'number') {
                const bid = Number(elite.bid.toFixed(2));
                const ask = Number(elite.ask.toFixed(2));
                diagnostics?.push({
                  provider: 'Swissquote Live Spot XAU/USD',
                  ok: true,
                  httpStatus: res.status,
                  durationMs: Date.now() - started
                });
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
        diagnostics?.push({
          provider: 'Swissquote Live Spot XAU/USD',
          ok: false,
          httpStatus: res.status,
          error: 'Invalid or empty XAU/USD quote payload',
          durationMs: Date.now() - started
        });
      } else {
        diagnostics?.push({
          provider: 'Swissquote Live Spot XAU/USD',
          ok: false,
          httpStatus: res.status,
          error: `HTTP ${res.status}`,
          durationMs: Date.now() - started
        });
      }
    } catch (err) {
      diagnostics?.push({
        provider: 'Swissquote Live Spot XAU/USD',
        ok: false,
        error: sanitizeErrorMessage(err),
        durationMs: Date.now() - started
      });
    }
  }

  // Provider 2: Binance PAXG/USDT
  {
    const started = Date.now();
    try {
      const res = await fetch('https://api.binance.com/api/v3/ticker/bookTicker?symbol=PAXGUSDT', {
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const d = await res.json().catch(() => null);
        const bid = Number(parseFloat(String(d?.bidPrice)).toFixed(2));
        const ask = Number(parseFloat(String(d?.askPrice)).toFixed(2));
        if (Number.isFinite(bid) && bid > 0 && Number.isFinite(ask) && ask > 0) {
          diagnostics?.push({
            provider: 'Binance PAXG/USDT Spot',
            ok: true,
            httpStatus: res.status,
            durationMs: Date.now() - started
          });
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
        diagnostics?.push({
          provider: 'Binance PAXG/USDT Spot',
          ok: false,
          httpStatus: res.status,
          error: 'Invalid PAXG/USDT bid/ask payload',
          durationMs: Date.now() - started
        });
      } else {
        diagnostics?.push({
          provider: 'Binance PAXG/USDT Spot',
          ok: false,
          httpStatus: res.status,
          error: `HTTP ${res.status}`,
          durationMs: Date.now() - started
        });
      }
    } catch (err) {
      diagnostics?.push({
        provider: 'Binance PAXG/USDT Spot',
        ok: false,
        error: sanitizeErrorMessage(err),
        durationMs: Date.now() - started
      });
    }
  }

  // Provider 3: Yahoo Finance COMEX Gold Futures (GC=F)
  {
    const started = Date.now();
    try {
      const yRes = await fetch(
        'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1d&range=5d',
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(4500) }
      );
      if (yRes.ok) {
        const yData = await yRes.json().catch(() => null);
        const meta = yData?.chart?.result?.[0]?.meta;
        if (typeof meta?.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)) {
          const bid = Number(meta.regularMarketPrice.toFixed(2));
          diagnostics?.push({
            provider: 'Yahoo Finance Gold (GC=F Spot)',
            ok: true,
            httpStatus: yRes.status,
            durationMs: Date.now() - started
          });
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
        diagnostics?.push({
          provider: 'Yahoo Finance Gold (GC=F Spot)',
          ok: false,
          httpStatus: yRes.status,
          error: 'Missing regularMarketPrice in Yahoo GC=F response',
          durationMs: Date.now() - started
        });
      } else {
        diagnostics?.push({
          provider: 'Yahoo Finance Gold (GC=F Spot)',
          ok: false,
          httpStatus: yRes.status,
          error: `HTTP ${yRes.status}`,
          durationMs: Date.now() - started
        });
      }
    } catch (err) {
      diagnostics?.push({
        provider: 'Yahoo Finance Gold (GC=F Spot)',
        ok: false,
        error: sanitizeErrorMessage(err),
        durationMs: Date.now() - started
      });
    }
  }

  throw new Error(
    'ไม่สามารถดึงราคา XAUUSD แบบ Real-time ได้จากทุกแหล่งข้อมูล (Swissquote / Binance / Yahoo Finance)'
  );
}

function normalizeBinanceKlines(rawKlines, liveSpot) {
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

async function fetchYahooGoldFallback(interval, range, liveSpot, aggregateTo4H, diagnostics) {
  const started = Date.now();
  const label = `Yahoo Finance Gold History (GC=F ${aggregateTo4H ? '4H' : '1D'})`;
  try {
    const yRes = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${interval}&range=${range}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(6000) }
    );
    if (!yRes.ok) {
      diagnostics?.push({
        provider: label,
        ok: false,
        httpStatus: yRes.status,
        error: `HTTP ${yRes.status}`,
        durationMs: Date.now() - started
      });
      return [];
    }
    const yData = await yRes.json().catch(() => null);
    const result = yData?.chart?.result?.[0];
    const timestamps = result?.timestamp || [];
    const q = result?.indicators?.quote?.[0] || {};
    const rawList = [];
    for (let i = 0; i < timestamps.length; i += 1) {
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
    if (rawList.length === 0) {
      diagnostics?.push({
        provider: label,
        ok: false,
        httpStatus: yRes.status,
        error: 'Empty GC=F candle series returned',
        durationMs: Date.now() - started
      });
      return [];
    }

    let grouped = rawList;
    if (aggregateTo4H) {
      const bucketMs = 4 * 3600 * 1000;
      const map = new Map();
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
    diagnostics?.push({
      provider: label,
      ok: true,
      httpStatus: yRes.status,
      durationMs: Date.now() - started
    });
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
  } catch (err) {
    diagnostics?.push({
      provider: label,
      ok: false,
      error: sanitizeErrorMessage(err),
      durationMs: Date.now() - started
    });
    return [];
  }
}

export async function fetchXauUsdMacroData(diagnostics) {
  const t4hStart = Date.now();
  const t1dStart = Date.now();

  const [quote, binance4HResult, binance1DResult] = await Promise.all([
    fetchLiveSpotQuote(diagnostics),
    fetch('https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=4h&limit=300', {
      signal: AbortSignal.timeout(5500)
    })
      .then((res) => ({ res, err: null }))
      .catch((err) => ({ res: null, err })),
    fetch('https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=1d&limit=300', {
      signal: AbortSignal.timeout(5500)
    })
      .then((res) => ({ res, err: null }))
      .catch((err) => ({ res: null, err }))
  ]);

  let candles4H = [];
  let candles1D = [];

  if (binance4HResult.res && binance4HResult.res.ok) {
    const raw4H = await binance4HResult.res.json().catch(() => null);
    if (Array.isArray(raw4H) && raw4H.length >= 220) {
      candles4H = normalizeBinanceKlines(raw4H, quote.bid);
      diagnostics?.push({
        provider: 'Binance PAXG/USDT 4H Klines',
        ok: true,
        httpStatus: binance4HResult.res.status,
        durationMs: Date.now() - t4hStart
      });
    } else {
      diagnostics?.push({
        provider: 'Binance PAXG/USDT 4H Klines',
        ok: false,
        httpStatus: binance4HResult.res.status,
        error: 'Invalid JSON or insufficient 4H bars',
        durationMs: Date.now() - t4hStart
      });
    }
  } else {
    diagnostics?.push({
      provider: 'Binance PAXG/USDT 4H Klines',
      ok: false,
      httpStatus: binance4HResult.res?.status,
      error: binance4HResult.err
        ? sanitizeErrorMessage(binance4HResult.err)
        : `HTTP ${binance4HResult.res?.status ?? 'ERR'}`,
      durationMs: Date.now() - t4hStart
    });
  }

  if (binance1DResult.res && binance1DResult.res.ok) {
    const raw1D = await binance1DResult.res.json().catch(() => null);
    if (Array.isArray(raw1D) && raw1D.length >= 220) {
      candles1D = normalizeBinanceKlines(raw1D, quote.bid);
      diagnostics?.push({
        provider: 'Binance PAXG/USDT 1D Klines',
        ok: true,
        httpStatus: binance1DResult.res.status,
        durationMs: Date.now() - t1dStart
      });
    } else {
      diagnostics?.push({
        provider: 'Binance PAXG/USDT 1D Klines',
        ok: false,
        httpStatus: binance1DResult.res.status,
        error: 'Invalid JSON or insufficient 1D bars',
        durationMs: Date.now() - t1dStart
      });
    }
  } else {
    diagnostics?.push({
      provider: 'Binance PAXG/USDT 1D Klines',
      ok: false,
      httpStatus: binance1DResult.res?.status,
      error: binance1DResult.err
        ? sanitizeErrorMessage(binance1DResult.err)
        : `HTTP ${binance1DResult.res?.status ?? 'ERR'}`,
      durationMs: Date.now() - t1dStart
    });
  }

  const fallbacks = [];
  if (candles4H.length < 220) {
    fallbacks.push(
      fetchYahooGoldFallback('1h', '3mo', quote.bid, true, diagnostics).then((bars) => {
        if (bars.length > candles4H.length) candles4H = bars;
      })
    );
  }
  if (candles1D.length < 220) {
    fallbacks.push(
      fetchYahooGoldFallback('1d', '2y', quote.bid, false, diagnostics).then((bars) => {
        if (bars.length > candles1D.length) candles1D = bars;
      })
    );
  }
  if (fallbacks.length > 0) {
    await Promise.allSettled(fallbacks);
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

function parseCronSettings(params) {
  const multRaw = Number(params.multiplier);
  const multiplier =
    Number.isFinite(multRaw) && multRaw > 0.1 && multRaw < 2 ? multRaw : DEFAULT_MULTIPLIER_9999;
  const cdRaw = Number(params.cooldownHours);
  const cooldownHours = Number.isFinite(cdRaw) && cdRaw >= 0 && cdRaw <= 168 ? cdRaw : 24;

  return {
    ...DEFAULT_MEGOLD_SETTINGS,
    multiplier,
    cooldownHours
  };
}

/**
 * Vercel Serverless Function (Node.js ESM) for /api/cron/scan and /api/scan.
 * Supports GET, POST, and HEAD with complete try-catch JSON error reporting.
 * @param {any} req
 * @param {any} res
 */
export default async function handler(req, res) {
  const diagnostics = [];
  const warnings = [];
  const endpointPath = String(req?.url || '/api/cron/scan').split('?')[0];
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

    if (!verifyCronSecret(req)) {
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

    const params = getMergedRequestParams(req);
    const thNow = getThailandTimeInfo();
    const forceType = String(params.force || '').toUpperCase();
    const testParam = String(params.test ?? '').toLowerCase();
    const bypassWeekend =
      forceType === 'TEST' ||
      forceType === 'BUY' ||
      forceType === 'SELL' ||
      forceType === 'MORNING' ||
      testParam === '1' ||
      testParam === 'true';

    // Weekend Filter (Asia/Bangkok): Skip Sat all day, Sun all day, Mon before 09:30 unless forced/tested
    if (thNow.isWeekendClosed && !bypassWeekend) {
      return res.status(200).json({
        success: true,
        endpoint: endpointPath,
        method: req.method,
        status: 'WEEKEND_MARKET_CLOSED',
        strategy: 'ME_GOLD_9999_MACRO_4H_1D',
        purity: '99.99%',
        weekendClosed: true,
        reason: thNow.weekendReason,
        thailandTime: `วัน${thNow.dayName} ${thNow.dateKey} ${thNow.timeText} Asia/Bangkok`,
        dispatch: {
          morningReport: { skipped: true, reason: thNow.weekendReason },
          buySignal: { skipped: true, reason: thNow.weekendReason },
          sellSignal: { skipped: true, reason: thNow.weekendReason }
        },
        checkedAt: new Date().toISOString()
      });
    }

    const settings = parseCronSettings(params);
    const notifyMode = String(params.notify || 'telegram').toLowerCase();

    const [marketRes, usdThbRes, fxHistoriesRes] = await Promise.allSettled([
      fetchXauUsdMacroData(diagnostics),
      fetchUsdThbRate(diagnostics),
      fetchUsdThbMacroHistories(diagnostics)
    ]);

    const externalErrors = [];

    if (marketRes.status === 'rejected') {
      externalErrors.push({
        service: 'XAUUSD Market Data (Swissquote / Binance / Yahoo Finance)',
        error: sanitizeErrorMessage(marketRes.reason, 'ไม่สามารถดึงข้อมูลราคาทองคำ XAUUSD ได้')
      });
    } else if (marketRes.value.candles4H.length === 0 && marketRes.value.candles1D.length === 0) {
      externalErrors.push({
        service: 'XAUUSD Historical Candles (Binance / Yahoo Finance)',
        error: 'ไม่สามารถดึงแท่งเทียน 4H และ 1D จากทั้ง Binance และ Yahoo Finance ได้'
      });
    }

    if (usdThbRes.status === 'rejected') {
      externalErrors.push({
        service: 'USD/THB ExchangeRate (Yahoo Finance / ER-API / Frankfurter)',
        error: sanitizeErrorMessage(usdThbRes.reason, 'ไม่สามารถดึงอัตราแลกเปลี่ยน USD/THB ได้')
      });
    }

    if (fxHistoriesRes.status === 'rejected') {
      warnings.push(
        `Yahoo Finance FX History: ${sanitizeErrorMessage(fxHistoriesRes.reason, 'ดึงข้อมูลย้อนหลังค่าเงินบาทไม่สำเร็จ ใช้เรทปัจจุบันแทน')}`
      );
    }

    if (
      externalErrors.length > 0 ||
      marketRes.status !== 'fulfilled' ||
      usdThbRes.status !== 'fulfilled'
    ) {
      return res.status(502).json({
        success: false,
        status: 'EXTERNAL_API_ERROR',
        stage: 'MARKET_DATA_FETCH',
        endpoint: endpointPath,
        method: req.method,
        error:
          externalErrors.map((e) => `${e.service}: ${e.error}`).join(' | ') ||
          'ดึงข้อมูลจาก API ภายนอกไม่สำเร็จ',
        details: externalErrors,
        warnings,
        providers: diagnostics,
        checkedAt: new Date().toISOString()
      });
    }

    const market = marketRes.value;
    const usdThb = usdThbRes.value;
    const fxHistories =
      fxHistoriesRes.status === 'fulfilled' ? fxHistoriesRes.value : { fxDaily: [], fx4H: [] };

    for (const diag of diagnostics) {
      if (!diag.ok && diag.error) {
        warnings.push(`${diag.provider}: ${diag.error}`);
      }
    }

    let evaluation;
    try {
      const candles4H = alignUsdThbToCandles(market.candles4H, fxHistories.fx4H, usdThb.rate);
      const candles1D = alignUsdThbToCandles(market.candles1D, fxHistories.fxDaily, usdThb.rate);

      evaluation = evaluateMeGoldMacro({
        candles4H,
        candles1D,
        xauUsdPrice: market.quote.bid,
        usdThbRate: usdThb.rate,
        settings,
        lastSignalAlertAt: cronState.lastSignalAlertAt,
        lastSellSignalAlertAt: cronState.lastSellSignalAlertAt
      });
    } catch (evalErr) {
      return res.status(500).json({
        success: false,
        status: 'EVALUATION_ERROR',
        stage: 'INDICATOR_EVALUATION',
        endpoint: endpointPath,
        method: req.method,
        error: sanitizeErrorMessage(evalErr, 'เกิดข้อผิดพลาดระหว่างคำนวณอินดิเคเตอร์และสัญญาณ'),
        providers: diagnostics,
        warnings,
        checkedAt: new Date().toISOString()
      });
    }

    const { envBotToken, envChatId } = getEnvTelegramCredentials();
    const canNotifyTelegram = notifyMode !== 'none' && Boolean(envBotToken && envChatId);

    let morningReportResult = { skipped: true };
    let signalResult = { skipped: true };
    let sellSignalResult = { skipped: true };
    let status = 'SCANNING_MACRO_4H_1D';

    // 1. Morning Summary Report (09:30 - 09:45 Asia/Bangkok)
    const shouldSendMorning =
      (!evaluation.isWeekendClosed || forceType === 'MORNING') &&
      ((evaluation.isMorningReportWindow &&
        cronState.lastMorningReportDate !== evaluation.thailandDateKey) ||
        forceType === 'MORNING');

    if (shouldSendMorning && evaluation.ready) {
      if (canNotifyTelegram) {
        try {
          const msg = formatTelegramMorningReport({ evaluation, settings });
          const tgRes = await dispatchTelegramSend({ message: msg, parseMode: 'HTML' });
          morningReportResult = tgRes.body;
          if (tgRes.body.success) {
            cronState.lastMorningReportDate = evaluation.thailandDateKey;
            status = 'MORNING_REPORT_SENT';
          }
        } catch (tgErr) {
          morningReportResult = {
            success: false,
            error: sanitizeErrorMessage(tgErr, 'ส่ง Morning Report ผ่าน Telegram ไม่สำเร็จ')
          };
        }
      } else {
        morningReportResult = { skipped: true, reason: 'Telegram env credentials not configured' };
      }
    }

    // 2. STRONG MACRO BUY Dispatch
    const shouldSendBuy =
      (!evaluation.isWeekendClosed || forceType === 'BUY') &&
      evaluation.ready &&
      (evaluation.allPassed || forceType === 'BUY');

    if (shouldSendBuy) {
      if (canNotifyTelegram) {
        try {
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
        } catch (tgErr) {
          signalResult = {
            success: false,
            error: sanitizeErrorMessage(tgErr, 'ส่งสัญญาณ Buy ผ่าน Telegram ไม่สำเร็จ')
          };
        }
      }
      status = 'SIGNAL_STRONG_MACRO_BUY';
    }

    // 3. MACRO SELL (1D Overbought RSI >= 78) Dispatch
    const shouldSendSell =
      (!evaluation.isWeekendClosed || forceType === 'SELL') &&
      evaluation.ready &&
      (evaluation.macroSellReady || forceType === 'SELL');

    if (shouldSendSell) {
      if (canNotifyTelegram) {
        try {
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
        } catch (tgErr) {
          sellSignalResult = {
            success: false,
            error: sanitizeErrorMessage(tgErr, 'ส่งสัญญาณ Sell ผ่าน Telegram ไม่สำเร็จ')
          };
        }
      }
      status = 'SIGNAL_MACRO_SELL_1D_OVERBOUGHT';
    }

    return res.status(200).json({
      success: true,
      endpoint: endpointPath,
      method: req.method,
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
        usdThbSource: usdThb.source,
        xauSource: market.quote.source,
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
      warnings,
      providers: diagnostics,
      checkedAt: new Date().toISOString()
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      status: 'UNEXPECTED_SCAN_ERROR',
      stage: 'SCAN_HANDLER',
      endpoint: endpointPath,
      method: req?.method || 'GET',
      error: sanitizeErrorMessage(error, 'เกิดข้อผิดพลาดที่ไม่คาดคิดระหว่างสแกนสัญญาณ'),
      warnings,
      providers: diagnostics,
      checkedAt: new Date().toISOString()
    });
  }
}
