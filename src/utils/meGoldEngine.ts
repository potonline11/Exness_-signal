import type {
  BollingerPoint,
  Candle,
  FilterCheckResult,
  IndicatorSeries,
  MeGoldEvaluation,
  MeGoldSettings,
  MeGoldTradePlan,
  SignalDirection
} from '../types/trading.js';

export const DEFAULT_MULTIPLIER_9999 = 0.4901; // 15.244g / 31.1035g for 99.99% Gold Bullion

export const DEFAULT_MEGOLD_SETTINGS: MeGoldSettings = {
  multiplier: DEFAULT_MULTIPLIER_9999,
  primeStartMinutes: 9 * 60 + 30, // 09:30 Asia/Bangkok (UTC+7)
  primeEndMinutes: 23 * 60 + 30, // 23:30 Asia/Bangkok (UTC+7)
  emaFastPeriod: 50,
  emaSlowPeriod: 200,
  rsiPeriod: 14,
  rsiBuyMax: 40, // 4H RSI pullback <= 40 then hook up
  rsiSellMin1D: 78, // 1D Overbought Macro Sell >= 78
  bbPeriod: 20,
  bbStdDev: 2,
  cooldownHours: 24, // 24-hour macro cooldown (independent for Buy & Sell)
  autoScanEnabled: true,
  autoTelegramEnabled: true,
  autoMorningReportEnabled: true,
  soundEnabled: true,
  telegramBotToken: '',
  telegramChatId: '',
  telegramChatIdDr: ''
};

const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

/**
 * Thailand Time (Asia/Bangkok, UTC+7) helper independent of local timezone.
 * Global Market Weekend Filter:
 *   - Saturday (day 6): Closed all day
 *   - Sunday (day 0): Closed all day
 *   - Monday (day 1) before 09:30: Closed
 */
export function getThailandTimeInfo(nowMs: number = Date.now()) {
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

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatCooldownRemaining(ms: number): string {
  if (ms <= 0) return 'พร้อมส่งสัญญาณ';
  const totalSec = Math.ceil(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h} ชม. ${String(m).padStart(2, '0')} นาที`;
  return `${m} นาที ${String(s).padStart(2, '0')} วินาที`;
}

/**
 * Thai Gold 99.99% ME GOLD Price (THB per Baht-weight)
 * Formula: XAUUSD * USD/THB * multiplier (default 0.4901)
 */
export function calculateMeGoldBahtPrice(
  xauUsdPrice: number,
  usdThbRate: number,
  multiplier: number = DEFAULT_MULTIPLIER_9999
): number {
  if (!Number.isFinite(xauUsdPrice) || !Number.isFinite(usdThbRate) || !Number.isFinite(multiplier)) {
    return 0;
  }
  if (xauUsdPrice <= 0 || usdThbRate <= 0 || multiplier <= 0) return 0;
  return Number((xauUsdPrice * usdThbRate * multiplier).toFixed(2));
}

/**
 * Convert historical XAUUSD candles (4H or 1D) into ME GOLD 99.99% (THB) candles
 * using each bar's aligned USD/THB rate * multiplier.
 */
export function buildThaiGoldCandles(
  xauCandles: Candle[],
  liveXauUsd: number,
  liveUsdThb: number,
  multiplier: number
): Candle[] {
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

/**
 * Macro Trend Profit Targets (NO Stop Loss):
 *  - TP1: Current Price + 10%
 *  - TP2: Current Price + 20%
 */
export function calculateMacroTradePlan(thaiGoldPrice: number): MeGoldTradePlan {
  if (!Number.isFinite(thaiGoldPrice) || thaiGoldPrice <= 0) {
    return {
      tp1Baht: 0,
      tp2Baht: 0,
      tp1DiffBaht: 0,
      tp2DiffBaht: 0
    };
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

export function computeEmaSeries(closes: number[], period: number): Array<number | null> {
  const result: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length < period || period < 1) return result;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += closes[i];
  }
  let prevEma = sum / period;
  result[period - 1] = prevEma;

  const k = 2 / (period + 1);
  for (let i = period; i < closes.length; i++) {
    prevEma = closes[i] * k + prevEma * (1 - k);
    result[i] = prevEma;
  }
  return result;
}

export function computeRsiSeries(closes: number[], period: number = 14): Array<number | null> {
  const result: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period || period < 1) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }

  return result;
}

export function computeBollingerSeries(
  closes: number[],
  period: number = 20,
  stdDevMult: number = 2
): BollingerPoint[] {
  const result: BollingerPoint[] = closes.map(() => ({
    upper: null,
    middle: null,
    lower: null
  }));
  if (closes.length < period || period < 2) return result;

  for (let i = period - 1; i < closes.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += closes[j];
    }
    const mean = sum / period;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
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

function buildIndicatorSeries(candles: Candle[], settings: MeGoldSettings): IndicatorSeries {
  const closes = candles.map(c => c.close);
  return {
    ema50: computeEmaSeries(closes, settings.emaFastPeriod),
    ema200: computeEmaSeries(closes, settings.emaSlowPeriod),
    rsi: computeRsiSeries(closes, settings.rsiPeriod),
    bb: computeBollingerSeries(closes, settings.bbPeriod, settings.bbStdDev)
  };
}

/**
 * Evaluate Strict Macro Trend (1D Trend + 4H Dip Pullback Entry) on Thai Gold 99.99% (THB)
 */
export function evaluateMeGoldMacro(params: {
  candles4H: Candle[];
  candles1D: Candle[];
  xauUsdPrice: number;
  usdThbRate: number;
  settings: MeGoldSettings;
  lastSignalAlertAt: number;
  lastSellSignalAlertAt?: number;
  nowMs?: number;
}): MeGoldEvaluation {
  const {
    candles4H,
    candles1D,
    xauUsdPrice,
    usdThbRate,
    settings,
    lastSignalAlertAt,
    lastSellSignalAlertAt = 0,
    nowMs = Date.now()
  } = params;
  const thTime = getThailandTimeInfo(nowMs);

  const liveXau =
    xauUsdPrice > 0
      ? xauUsdPrice
      : candles4H.length > 0
      ? candles4H[candles4H.length - 1].close
      : 0;

  const thaiCandles4H = buildThaiGoldCandles(candles4H, liveXau, usdThbRate, settings.multiplier);
  const thaiCandles1D = buildThaiGoldCandles(candles1D, liveXau, usdThbRate, settings.multiplier);

  const series4H = buildIndicatorSeries(thaiCandles4H, settings);
  const series1D = buildIndicatorSeries(thaiCandles1D, settings);

  const n4H = thaiCandles4H.length;
  const n1D = thaiCandles1D.length;

  const thaiGoldPrice = calculateMeGoldBahtPrice(liveXau, usdThbRate, settings.multiplier);
  const prev4HClose = n4H >= 2 ? thaiCandles4H[n4H - 2].close : thaiGoldPrice;
  const thaiGoldChange4H = n4H >= 2 ? Number((thaiGoldPrice - prev4HClose).toFixed(2)) : 0;
  const thaiGoldChange4HPct =
    n4H >= 2 && prev4HClose > 0 ? Number(((thaiGoldChange4H / prev4HClose) * 100).toFixed(2)) : 0;

  const tradePlan = calculateMacroTradePlan(thaiGoldPrice);

  const cooldownMs = Math.max(0, settings.cooldownHours) * 60 * 60 * 1000;
  const elapsedSinceAlert = lastSignalAlertAt > 0 ? nowMs - lastSignalAlertAt : Number.MAX_SAFE_INTEGER;
  const cooldownActive = lastSignalAlertAt > 0 && elapsedSinceAlert < cooldownMs;
  const cooldownRemainingMs = cooldownActive ? Math.max(0, cooldownMs - elapsedSinceAlert) : 0;

  const elapsedSinceSellAlert =
    lastSellSignalAlertAt > 0 ? nowMs - lastSellSignalAlertAt : Number.MAX_SAFE_INTEGER;
  const sellCooldownActive = lastSellSignalAlertAt > 0 && elapsedSinceSellAlert < cooldownMs;
  const sellCooldownRemainingMs = sellCooldownActive
    ? Math.max(0, cooldownMs - elapsedSinceSellAlert)
    : 0;

  // 1) Prime Time & Weekend Filter (Asia/Bangkok)
  const inPrimeWindow =
    !thTime.isWeekendClosed &&
    (settings.primeStartMinutes <= settings.primeEndMinutes
      ? thTime.totalMinutes >= settings.primeStartMinutes &&
        thTime.totalMinutes <= settings.primeEndMinutes
      : thTime.totalMinutes >= settings.primeStartMinutes ||
        thTime.totalMinutes <= settings.primeEndMinutes);

  const primeTime: FilterCheckResult = {
    key: 'primeTime',
    title: '1. Prime Time & Weekend Filter',
    passed: inPrimeWindow,
    summary: thTime.isWeekendClosed
      ? `ตลาดโลกปิด (วัน${thTime.dayName} ${thTime.hmText} น.)`
      : `วัน${thTime.dayName} ${thTime.hmText} น. (Asia/Bangkok)`,
    detail: thTime.isWeekendClosed
      ? thTime.weekendReason
      : inPrimeWindow
      ? `เปิดสแกนช่วง ${formatMinutesToHHMM(settings.primeStartMinutes)} - ${formatMinutesToHHMM(settings.primeEndMinutes)} น. (จันทร์–ศุกร์)`
      : `นอกช่วงเวลา ${formatMinutesToHHMM(settings.primeStartMinutes)} - ${formatMinutesToHHMM(settings.primeEndMinutes)} น.`
  };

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
    const waiting = (key: FilterCheckResult['key'], title: string): FilterCheckResult => ({
      key,
      title,
      passed: false,
      directionTag: 'NONE',
      summary: 'กำลังโหลดข้อมูล 4H & 1D',
      detail: `4H: ${n4H} แท่ง · 1D: ${n1D} แท่ง (ต้องการ ≥ ${settings.emaSlowPeriod + 1} แท่ง)`
    });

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
      thaiGoldChange4H: 0,
      thaiGoldChange4HPct: 0,
      ema50_1D: 0,
      ema200_1D: 0,
      rsiPrev1D: 50,
      rsiCurr1D: 50,
      bbUpper1D: 0,
      isOverbought1D: false,
      rsiHookDown1D: false,
      breakUpperBB1D: false,
      ema50_4H: 0,
      ema200_4H: 0,
      rsiPrev4H: 50,
      rsiCurr4H: 50,
      bbUpper4H: 0,
      bbMiddle4H: 0,
      bbLower4H: 0,
      nearEma50_4H: false,
      nearLowerBB_4H: false,
      tradePlan,
      cooldownActive,
      cooldownRemainingMs,
      sellCooldownActive,
      sellCooldownRemainingMs,
      filters: {
        primeTime,
        macroTrend1D: waiting('macroTrend1D', '2. เทรนด์รายวัน 1D (Macro Uptrend)'),
        rsiHook4H: waiting('rsiHook4H', '3. จังหวะย่อตัว 4H RSI Hook Up'),
        pullbackCooldown4H: waiting('pullbackCooldown4H', '4. โซนแนวรับ 4H & Cooldown 24 ชม.'),
        overbought1D: waiting('overbought1D', `5. 1D Overbought Filter (RSI ≥ ${settings.rsiSellMin1D})`)
      },
      allPassed: false,
      macroSellReady: false,
      signal: 'NONE',
      evaluatedBarTime: n4H > 0 ? thaiCandles4H[n4H - 1].time : 0,
      evaluated1DBarTime: n1D > 0 ? thaiCandles1D[n1D - 1].time : 0,
      thaiCandles4H,
      thaiCandles1D,
      series4H,
      series1D
    };
  }

  const currBar4H = thaiCandles4H[n4H - 1];
  const currBar1D = thaiCandles1D[n1D - 1];
  const ema50_1D = Number((series1D.ema50[n1D - 1] as number).toFixed(2));
  const ema200_1D = Number((series1D.ema200[n1D - 1] as number).toFixed(2));
  const rsiCurr1D = Number((series1D.rsi[n1D - 1] as number).toFixed(2));
  const rsiPrev1D = Number((series1D.rsi[n1D - 2] as number).toFixed(2));
  const bbUpper1D = Number((series1D.bb[n1D - 1].upper as number).toFixed(2));

  const ema50_4H = Number((series4H.ema50[n4H - 1] as number).toFixed(2));
  const ema200_4H = Number((series4H.ema200[n4H - 1] as number).toFixed(2));
  const rsiCurr4H = Number((series4H.rsi[n4H - 1] as number).toFixed(2));
  const rsiPrev4H = Number((series4H.rsi[n4H - 2] as number).toFixed(2));
  const bbUpper4H = Number((series4H.bb[n4H - 1].upper as number).toFixed(2));
  const bbMiddle4H = Number((series4H.bb[n4H - 1].middle as number).toFixed(2));
  const bbLower4H = Number((series4H.bb[n4H - 1].lower as number).toFixed(2));

  // 2) Strict 1D Macro Uptrend Filter: Current Price > EMA 200 (1D) AND EMA 50 (1D) > EMA 200 (1D)
  const priceAboveEma200_1D = thaiGoldPrice > ema200_1D;
  const ema50AboveEma200_1D = ema50_1D > ema200_1D;
  const macroTrend1DPassed = priceAboveEma200_1D && ema50AboveEma200_1D;

  const macroTrend1D: FilterCheckResult = {
    key: 'macroTrend1D',
    title: '2. เทรนด์รายวัน 1D (Macro Uptrend)',
    passed: macroTrend1DPassed,
    directionTag: macroTrend1DPassed ? 'STRONG_MACRO_BUY' : 'NONE',
    summary: macroTrend1DPassed ? 'ขาขึ้นใหญ่แข็งแกร่ง (1D Bullish)' : 'ยังไม่เข้าเงื่อนไขขาขึ้นรายวัน',
    detail: `ราคา ${formatThaiCurrency(thaiGoldPrice)} ${priceAboveEma200_1D ? '>' : '≤'} EMA200(1D) ${formatThaiCurrency(ema200_1D)} · EMA50(1D) ${formatThaiCurrency(ema50_1D)}`
  };

  // 3) 4H RSI (14) Pullback & Hook Up: RSI[prev] <= 40 AND RSI[curr] > RSI[prev]
  const rsiHook4HPassed = rsiPrev4H <= settings.rsiBuyMax && rsiCurr4H > rsiPrev4H;

  const rsiHook4H: FilterCheckResult = {
    key: 'rsiHook4H',
    title: '3. จังหวะย่อตัว 4H RSI (14) Hook Up',
    passed: rsiHook4HPassed,
    directionTag: rsiHook4HPassed ? 'STRONG_MACRO_BUY' : 'NONE',
    summary: `RSI (4H) ${rsiPrev4H.toFixed(1)} → ${rsiCurr4H.toFixed(1)}`,
    detail: rsiHook4HPassed
      ? `ย่อตัว ≤ ${settings.rsiBuyMax} และเริ่มหักหัวขึ้นบนกราฟ 4H แล้ว`
      : `รอ RSI (4H) ย่อลง ≤ ${settings.rsiBuyMax} แล้วหักหัวขึ้น (Hook Up)`
  };

  // 4) 4H Pullback Support Zone (Near EMA 50 (4H) or Lower BB (4H)) & 24H Cooldown
  // "ใกล้เส้น EMA 50 (4H)" = within +0.5% above EMA50 or below it
  // "ใกล้ขอบล่าง Bollinger Bands (4H)" = within +0.3% above Lower BB or touching/piercing it
  const nearEma50_4H =
    currBar4H.low <= ema50_4H * 1.005 || thaiGoldPrice <= ema50_4H * 1.005;
  const nearLowerBB_4H =
    currBar4H.low <= bbLower4H * 1.003 || thaiGoldPrice <= bbLower4H * 1.003;
  const inPullbackZone = nearEma50_4H || nearLowerBB_4H;
  const pullbackPassed = !cooldownActive && inPullbackZone;

  let zoneSummary = 'ราคายังอยู่สูงกว่าโซนย่อตัว 4H';
  if (cooldownActive) {
    zoneSummary = `Cooldown ${formatCooldownRemaining(cooldownRemainingMs)}`;
  } else if (nearLowerBB_4H && nearEma50_4H) {
    zoneSummary = 'ย่อลงแตะทั้ง EMA 50 และขอบล่าง BB (4H)';
  } else if (nearLowerBB_4H) {
    zoneSummary = 'ย่อลงใกล้/แตะขอบล่าง BB (4H)';
  } else if (nearEma50_4H) {
    zoneSummary = 'ย่อลงใกล้เส้น EMA 50 (4H)';
  }

  const pullbackCooldown4H: FilterCheckResult = {
    key: 'pullbackCooldown4H',
    title: '4. โซนแนวรับ 4H & Cooldown 24 ชม.',
    passed: pullbackPassed,
    directionTag: pullbackPassed ? 'STRONG_MACRO_BUY' : 'NONE',
    summary: zoneSummary,
    detail: cooldownActive
      ? `หน่วงเวลา ${settings.cooldownHours} ชม. หลังส่งสัญญาณรอบล่าสุด`
      : `EMA50(4H) ${formatThaiCurrency(ema50_4H)} บ. · BB ล่าง(4H) ${formatThaiCurrency(bbLower4H)} บ.`
  };

  // 5) 1D Overbought Filter (Macro Sell Alert):
  //    (1) 1D RSI (14) >= 78 (previous or current reached extreme overbought)
  //    (2) RSI Current < RSI Previous (Hook Down) OR Price breaks above Upper BB (1D)
  const isOverbought1D = rsiCurr1D >= settings.rsiSellMin1D || rsiPrev1D >= settings.rsiSellMin1D;
  const rsiHookDown1D = rsiCurr1D < rsiPrev1D;
  const breakUpperBB1D = currBar1D.high >= bbUpper1D || thaiGoldPrice >= bbUpper1D;
  const macroSellConditionMet = isOverbought1D && (rsiHookDown1D || breakUpperBB1D);
  const macroSellReady =
    !thTime.isWeekendClosed && primeTime.passed && !sellCooldownActive && macroSellConditionMet;

  let overboughtDetail = `รอ 1D RSI ≥ ${settings.rsiSellMin1D} + หักหัวลง หรือทะลุ BB บน (${formatThaiCurrency(bbUpper1D)} บ.)`;
  if (sellCooldownActive) {
    overboughtDetail = `Cooldown ฝั่งขาย ${formatCooldownRemaining(sellCooldownRemainingMs)}`;
  } else if (macroSellConditionMet) {
    overboughtDetail =
      rsiHookDown1D && breakUpperBB1D
        ? `Overbought รุนแรง + RSI หักหัวลง + ทะลุ BB บน 1D (${formatThaiCurrency(bbUpper1D)} บ.)`
        : rsiHookDown1D
        ? `Overbought รุนแรง (≥ ${settings.rsiSellMin1D}) และ RSI รายวันเริ่มหักหัวลง`
        : `Overbought รุนแรง (≥ ${settings.rsiSellMin1D}) และราคาทะลุกรอบบน BB 1D (${formatThaiCurrency(bbUpper1D)} บ.)`;
  } else if (isOverbought1D) {
    overboughtDetail = `เข้าเขต Overbought ≥ ${settings.rsiSellMin1D} แล้ว · รอ RSI หักหัวลงหรือทะลุ BB บน`;
  }

  const overbought1D: FilterCheckResult = {
    key: 'overbought1D',
    title: `5. 1D Overbought Filter (RSI ≥ ${settings.rsiSellMin1D})`,
    passed: macroSellConditionMet && !sellCooldownActive,
    directionTag: macroSellConditionMet ? 'MACRO_SELL' : 'NONE',
    summary: `RSI (1D) ${rsiPrev1D.toFixed(1)} → ${rsiCurr1D.toFixed(1)}`,
    detail: overboughtDetail
  };

  const strongBuyReady =
    !thTime.isWeekendClosed &&
    primeTime.passed &&
    macroTrend1D.passed &&
    rsiHook4H.passed &&
    pullbackCooldown4H.passed &&
    !cooldownActive;

  let signal: SignalDirection = 'NONE';
  if (macroSellReady) {
    signal = 'MACRO_SELL';
  } else if (strongBuyReady) {
    signal = 'STRONG_MACRO_BUY';
  }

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
    thaiGoldChange4H,
    thaiGoldChange4HPct,
    ema50_1D,
    ema200_1D,
    rsiPrev1D,
    rsiCurr1D,
    bbUpper1D,
    isOverbought1D,
    rsiHookDown1D,
    breakUpperBB1D,
    ema50_4H,
    ema200_4H,
    rsiPrev4H,
    rsiCurr4H,
    bbUpper4H,
    bbMiddle4H,
    bbLower4H,
    nearEma50_4H,
    nearLowerBB_4H,
    tradePlan,
    cooldownActive,
    cooldownRemainingMs,
    sellCooldownActive,
    sellCooldownRemainingMs,
    filters: {
      primeTime,
      macroTrend1D,
      rsiHook4H,
      pullbackCooldown4H,
      overbought1D
    },
    allPassed: strongBuyReady,
    macroSellReady,
    signal,
    evaluatedBarTime: currBar4H.time,
    evaluated1DBarTime: currBar1D.time,
    thaiCandles4H,
    thaiCandles1D,
    series4H,
    series1D
  };
}

export function formatThaiCurrency(amount: number): string {
  return Math.round(amount).toLocaleString('th-TH');
}

export function formatTelegramTradePlanLines(evaluation: MeGoldEvaluation): string[] {
  const { tradePlan } = evaluation;
  const tp1Gain = Math.abs(Math.round(tradePlan.tp1DiffBaht));
  const tp2Gain = Math.abs(Math.round(tradePlan.tp2DiffBaht));

  return [
    `🎯 <b>แผนถือรอรอบใหญ่ทำกำไรใน ME GOLD 99.99%:</b>`,
    `• เป้าขายทำกำไร 1 (+10%): <b>${formatThaiCurrency(tradePlan.tp1Baht)} บาท</b> (+${tp1Gain.toLocaleString('th-TH')} บาท)`,
    `• เป้าขายทำกำไร 2 (+20%): <b>${formatThaiCurrency(tradePlan.tp2Baht)} บาท</b> (+${tp2Gain.toLocaleString('th-TH')} บาท)`
  ];
}

export function formatTelegramMacroSignalMessage(params: {
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
  isManualTest?: boolean;
}): string {
  const { evaluation, settings, isManualTest = false } = params;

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

export function formatTelegramMacroSellMessage(params: {
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
  isManualTest?: boolean;
}): string {
  const { evaluation, settings, isManualTest = false } = params;
  const triggerReasons: string[] = [];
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

export function formatTelegramMorningReport(params: {
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
}): string {
  const { evaluation, settings } = params;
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

export function formatTelegramTestMessage(params: {
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
}): string {
  const { evaluation, settings } = params;
  return [
    `🔔 <b>ทดสอบการเชื่อมต่อ Telegram — ME GOLD 99.99% Macro Scanner (4H & 1D)</b>`,
    `━━━━━━━━━━━━━━━━━━`,
    `🏅 ราคาทองคำแท่ง 99.99% ประมาณ: <b>${formatThaiCurrency(evaluation.thaiGoldPrice)} บาท</b>`,
    `💵 XAUUSD: $${evaluation.xauUsdPrice.toFixed(2)} | USD/THB: ${evaluation.usdThbRate.toFixed(3)}`,
    `📐 ตัวคูณสูตร 99.99%: ${settings.multiplier}`,
    `📊 RSI รายวัน (1D): ${evaluation.rsiPrev1D.toFixed(1)} → ${evaluation.rsiCurr1D.toFixed(1)} (เกณฑ์ขายรอบใหญ่ ≥ ${settings.rsiSellMin1D})`,
    `🕒 เวลาไทย: วัน${evaluation.thailandDayName} ${evaluation.thailandDateKey} ${evaluation.thailandTimeText} น.`,
    ...(evaluation.isWeekendClosed ? [`⏸ สถานะตลาด: ${evaluation.weekendReason}`] : []),
    `━━━━━━━━━━━━━━━━━━`,
    ...formatTelegramTradePlanLines(evaluation),
    `━━━━━━━━━━━━━━━━━━`,
    `✅ การเชื่อมต่อ Bot Token และ Chat ID ใช้งานได้ปกติ`
  ].join('\n');
}

export function playSignalChime(type: 'STRONG_MACRO_BUY' | 'MACRO_SELL' | 'INFO') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    osc.type = 'sine';
    if (type === 'STRONG_MACRO_BUY') {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.12);
    } else if (type === 'MACRO_SELL') {
      osc.frequency.setValueAtTime(784, now);
      osc.frequency.setValueAtTime(523, now + 0.14);
    } else {
      osc.frequency.setValueAtTime(587, now);
    }

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.start(now);
    osc.stop(now + 0.34);
  } catch {
    // Ignore autoplay restriction errors
  }
}
