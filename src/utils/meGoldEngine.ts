import type {
  BollingerPoint,
  Candle,
  FilterCheckResult,
  IndicatorSeries,
  MeGoldEvaluation,
  MeGoldSettings,
  SignalDirection
} from '../types/trading.js';

export const DEFAULT_MEGOLD_SETTINGS: MeGoldSettings = {
  multiplier: 0.4742,
  primeStartMinutes: 9 * 60 + 30, // 09:30 UTC+7
  primeEndMinutes: 23 * 60 + 30, // 23:30 UTC+7
  emaFastPeriod: 50,
  emaSlowPeriod: 200,
  rsiPeriod: 14,
  rsiBuyMax: 38,
  rsiSellMin: 70,
  bbPeriod: 20,
  bbStdDev: 2,
  cooldownHours: 4,
  autoScanEnabled: true,
  autoTelegramEnabled: true,
  autoMorningReportEnabled: true,
  soundEnabled: true,
  telegramBotToken: '',
  telegramChatId: ''
};

/**
 * Thailand Time (UTC+7) helper independent of browser/server local timezone
 */
export function getThailandTimeInfo(nowMs: number = Date.now()) {
  const thMs = nowMs + 7 * 60 * 60 * 1000;
  const d = new Date(thMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const second = d.getUTCSeconds();

  const totalMinutes = hour * 60 + minute;
  const dateKey = `${year}-${month}-${day}`;
  const timeText = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  const hmText = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  return {
    dateKey,
    timeText,
    hmText,
    hour,
    minute,
    totalMinutes,
    // Morning summary window: 09:30 - 09:45 Thailand time
    isMorningReportWindow: totalMinutes >= 9 * 60 + 30 && totalMinutes <= 9 * 60 + 45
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
 * Thai Gold 96.5% ME GOLD Buy Offer Estimate (THB per Baht-weight)
 * Formula: XAUUSD * USD/THB * multiplier (default 0.4742)
 */
export function calculateMeGoldBahtPrice(
  xauUsdPrice: number,
  usdThbRate: number,
  multiplier: number = 0.4742
): number {
  if (!Number.isFinite(xauUsdPrice) || !Number.isFinite(usdThbRate) || !Number.isFinite(multiplier)) {
    return 0;
  }
  if (xauUsdPrice <= 0 || usdThbRate <= 0 || multiplier <= 0) return 0;
  return Number((xauUsdPrice * usdThbRate * multiplier).toFixed(2));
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

export function evaluateMeGold1H(params: {
  candles: Candle[];
  xauUsdPrice: number;
  usdThbRate: number;
  settings: MeGoldSettings;
  lastSignalAlertAt: number;
  nowMs?: number;
}): MeGoldEvaluation {
  const { candles, xauUsdPrice, usdThbRate, settings, lastSignalAlertAt, nowMs = Date.now() } = params;
  const thTime = getThailandTimeInfo(nowMs);
  const closes = candles.map(c => c.close);

  const ema50Series = computeEmaSeries(closes, settings.emaFastPeriod);
  const ema200Series = computeEmaSeries(closes, settings.emaSlowPeriod);
  const rsiSeries = computeRsiSeries(closes, settings.rsiPeriod);
  const bbSeries = computeBollingerSeries(closes, settings.bbPeriod, settings.bbStdDev);

  const series: IndicatorSeries = {
    ema50: ema50Series,
    ema200: ema200Series,
    rsi: rsiSeries,
    bb: bbSeries
  };

  const n = candles.length;
  const livePrice = xauUsdPrice > 0 ? xauUsdPrice : n > 0 ? candles[n - 1].close : 0;
  const thaiGoldPrice = calculateMeGoldBahtPrice(livePrice, usdThbRate, settings.multiplier);

  const cooldownMs = Math.max(0, settings.cooldownHours) * 60 * 60 * 1000;
  const elapsedSinceAlert = lastSignalAlertAt > 0 ? nowMs - lastSignalAlertAt : Number.MAX_SAFE_INTEGER;
  const cooldownActive = lastSignalAlertAt > 0 && elapsedSinceAlert < cooldownMs;
  const cooldownRemainingMs = cooldownActive ? Math.max(0, cooldownMs - elapsedSinceAlert) : 0;

  // 1) Prime Time Filter: 09:30 - 23:30 UTC+7
  const inPrimeWindow =
    settings.primeStartMinutes <= settings.primeEndMinutes
      ? thTime.totalMinutes >= settings.primeStartMinutes &&
        thTime.totalMinutes <= settings.primeEndMinutes
      : thTime.totalMinutes >= settings.primeStartMinutes ||
        thTime.totalMinutes <= settings.primeEndMinutes;

  const primeTime: FilterCheckResult = {
    key: 'primeTime',
    title: '1. Prime Time Filter',
    passed: inPrimeWindow,
    summary: `${thTime.hmText} น. (UTC+7)`,
    detail: inPrimeWindow
      ? `อยู่ในช่วงเวลาทำงาน ${formatMinutesToHHMM(settings.primeStartMinutes)} - ${formatMinutesToHHMM(settings.primeEndMinutes)} น.`
      : `นอกช่วงเวลา ${formatMinutesToHHMM(settings.primeStartMinutes)} - ${formatMinutesToHHMM(settings.primeEndMinutes)} น.`
  };

  const hasEnoughBars =
    n >= Math.max(settings.emaSlowPeriod + 2, 205) &&
    ema200Series[n - 1] !== null &&
    ema50Series[n - 1] !== null &&
    rsiSeries[n - 1] !== null &&
    rsiSeries[n - 2] !== null &&
    bbSeries[n - 1].upper !== null &&
    bbSeries[n - 1].lower !== null;

  if (!hasEnoughBars) {
    const waitingFilter = (key: FilterCheckResult['key'], title: string): FilterCheckResult => ({
      key,
      title,
      passed: false,
      directionTag: 'NONE',
      summary: 'กำลังโหลดข้อมูล 1H',
      detail: `ต้องการอย่างน้อย ${settings.emaSlowPeriod + 2} แท่ง (ปัจจุบัน ${n} แท่ง)`
    });

    return {
      ready: false,
      barsCount: n,
      thailandDateKey: thTime.dateKey,
      thailandTimeText: thTime.timeText,
      isMorningReportWindow: thTime.isMorningReportWindow,
      xauUsdPrice: livePrice,
      usdThbRate,
      thaiGoldPrice,
      ema50: 0,
      ema200: 0,
      rsiPrev: 50,
      rsiCurr: 50,
      bbUpper: 0,
      bbMiddle: 0,
      bbLower: 0,
      cooldownActive,
      cooldownRemainingMs,
      filters: {
        primeTime,
        majorTrend: waitingFilter('majorTrend', '2. Major Trend Filter'),
        rsiHook: waitingFilter('rsiHook', '3. RSI Hook Filter'),
        bbCooldown: waitingFilter('bbCooldown', '4. Bollinger Bands & Cooldown')
      },
      allPassed: false,
      signal: 'NONE',
      evaluatedBarTime: n > 0 ? candles[n - 1].time : 0,
      series
    };
  }

  const currBar = candles[n - 1];
  const ema50 = Number((ema50Series[n - 1] as number).toFixed(2));
  const ema200 = Number((ema200Series[n - 1] as number).toFixed(2));
  const rsiCurr = Number((rsiSeries[n - 1] as number).toFixed(2));
  const rsiPrev = Number((rsiSeries[n - 2] as number).toFixed(2));
  const bbUpper = Number((bbSeries[n - 1].upper as number).toFixed(2));
  const bbMiddle = Number((bbSeries[n - 1].middle as number).toFixed(2));
  const bbLower = Number((bbSeries[n - 1].lower as number).toFixed(2));

  // 2) Major Trend Filter: Current Price > EMA 200 AND EMA 50 > EMA 200 (Major Uptrend)
  const priceAboveEma200 = livePrice > ema200;
  const ema50AboveEma200 = ema50 > ema200;
  const majorTrendPassed = priceAboveEma200 && ema50AboveEma200;

  const majorTrend: FilterCheckResult = {
    key: 'majorTrend',
    title: '2. Major Trend Filter',
    passed: majorTrendPassed,
    directionTag: majorTrendPassed ? 'BUY' : 'NONE',
    summary: majorTrendPassed ? 'ขาขึ้นใหญ่ (Bullish)' : 'ยังไม่เข้าเงื่อนไขขาขึ้นใหญ่',
    detail: `ราคา $${livePrice.toFixed(2)} ${priceAboveEma200 ? '>' : '≤'} EMA200 $${ema200.toFixed(2)} · EMA50 $${ema50.toFixed(2)}`
  };

  // 3) RSI (14) Hook Filter:
  // BUY: prev <= 38 & curr > prev (หักหัวขึ้น)
  // SELL: prev >= 70 & curr < prev (หักหัวลง)
  const rsiBuyHook = rsiPrev <= settings.rsiBuyMax && rsiCurr > rsiPrev;
  const rsiSellHook = rsiPrev >= settings.rsiSellMin && rsiCurr < rsiPrev;
  const rsiHookPassed = rsiBuyHook || rsiSellHook;
  const rsiDirection: SignalDirection = rsiBuyHook ? 'BUY' : rsiSellHook ? 'SELL' : 'NONE';

  const rsiHook: FilterCheckResult = {
    key: 'rsiHook',
    title: '3. RSI (14) Hook Filter',
    passed: rsiHookPassed,
    directionTag: rsiDirection,
    summary: `RSI ${rsiPrev.toFixed(1)} → ${rsiCurr.toFixed(1)}`,
    detail: rsiBuyHook
      ? `สัญญาณซื้อ: RSI แท่งก่อน ≤ ${settings.rsiBuyMax} และหักหัวขึ้น`
      : rsiSellHook
      ? `สัญญาณขาย: RSI แท่งก่อน ≥ ${settings.rsiSellMin} และหักหัวลง`
      : `รอ RSI ≤ ${settings.rsiBuyMax} หักขึ้น (ซื้อ) หรือ ≥ ${settings.rsiSellMin} หักลง (ขาย)`
  };

  // 4) Bollinger Bands (20, 2) & Cooldown (4H)
  const touchLowerBB = currBar.low <= bbLower || livePrice <= bbLower;
  const touchUpperBB = currBar.high >= bbUpper || livePrice >= bbUpper;

  let bbDirection: SignalDirection = 'NONE';
  if (touchLowerBB) bbDirection = 'BUY';
  else if (touchUpperBB) bbDirection = 'SELL';

  const bbPassed = !cooldownActive && (touchLowerBB || touchUpperBB);
  const bbCooldown: FilterCheckResult = {
    key: 'bbCooldown',
    title: '4. Bollinger Bands & Cooldown',
    passed: bbPassed,
    directionTag: bbDirection,
    summary: cooldownActive
      ? `Cooldown ${formatCooldownRemaining(cooldownRemainingMs)}`
      : touchLowerBB
      ? 'แตะขอบล่าง BB (โซนซื้อ)'
      : touchUpperBB
      ? 'แตะขอบบน BB (โซนขาย)'
      : 'ราคาอยู่กลางกรอบ BB',
    detail: cooldownActive
      ? `หน่วงเวลา ${settings.cooldownHours} ชม. หลังส่งแจ้งเตือนล่าสุด`
      : `BB ล่าง $${bbLower.toFixed(2)} · BB บน $${bbUpper.toFixed(2)}`
  };

  let signal: SignalDirection = 'NONE';
  if (primeTime.passed && majorTrend.passed && !cooldownActive) {
    if (rsiBuyHook && touchLowerBB) {
      signal = 'BUY';
    } else if (rsiSellHook && touchUpperBB) {
      signal = 'SELL';
    }
  }

  const allPassed = signal !== 'NONE';

  return {
    ready: true,
    barsCount: n,
    thailandDateKey: thTime.dateKey,
    thailandTimeText: thTime.timeText,
    isMorningReportWindow: thTime.isMorningReportWindow,
    xauUsdPrice: livePrice,
    usdThbRate,
    thaiGoldPrice,
    ema50,
    ema200,
    rsiPrev,
    rsiCurr,
    bbUpper,
    bbMiddle,
    bbLower,
    cooldownActive,
    cooldownRemainingMs,
    filters: {
      primeTime,
      majorTrend,
      rsiHook,
      bbCooldown
    },
    allPassed,
    signal,
    evaluatedBarTime: currBar.time,
    series
  };
}

export function formatThaiCurrency(amount: number): string {
  return Math.round(amount).toLocaleString('th-TH');
}

export function formatTelegramSignalMessage(params: {
  direction: 'BUY' | 'SELL';
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
  isManualTest?: boolean;
}): string {
  const { direction, evaluation, settings, isManualTest = false } = params;
  const header =
    direction === 'BUY'
      ? `🟢 <b>ME GOLD 96.5% — สัญญาณซื้อ (BUY)</b>`
      : `🔴 <b>ME GOLD 96.5% — สัญญาณขาย (SELL)</b>`;

  return [
    header + (isManualTest ? ' <i>[ทดสอบ]</i>' : ''),
    `━━━━━━━━━━━━━━━━━━`,
    `🏅 <b>ราคาทองไทย ME GOLD ประมาณ:</b> <b>${formatThaiCurrency(evaluation.thaiGoldPrice)} บาท</b>`,
    `💵 <b>XAUUSD (1H):</b> $${evaluation.xauUsdPrice.toFixed(2)}`,
    `💱 <b>USD/THB:</b> ${evaluation.usdThbRate.toFixed(3)} บาท (ตัวคูณ ${settings.multiplier})`,
    `━━━━━━━━━━━━━━━━━━`,
    `📊 <b>ตัวกรอง 4 ชั้น (Timeframe 1H):</b>`,
    `• Prime Time: ${evaluation.filters.primeTime.passed ? 'PASS' : 'BLOCK'} (${evaluation.thailandTimeText} น.)`,
    `• Major Trend: ${evaluation.filters.majorTrend.passed ? 'PASS' : 'BLOCK'} (EMA50 ${evaluation.ema50.toFixed(2)} / EMA200 ${evaluation.ema200.toFixed(2)})`,
    `• RSI (14) Hook: ${evaluation.rsiPrev.toFixed(1)} → ${evaluation.rsiCurr.toFixed(1)}`,
    `• BB (20,2): ล่าง $${evaluation.bbLower.toFixed(2)} | บน $${evaluation.bbUpper.toFixed(2)}`,
    `━━━━━━━━━━━━━━━━━━`,
    `⏳ <i>ระบบเริ่ม Cooldown ${settings.cooldownHours} ชั่วโมงหลังแจ้งเตือนนี้</i>`
  ].join('\n');
}

export function formatTelegramMorningReport(params: {
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
}): string {
  const { evaluation, settings } = params;
  return [
    `☀️ <b>ME GOLD 96.5% — รายงานสรุปสถานะรอบเช้า (1H)</b>`,
    `🗓 วันที่ ${evaluation.thailandDateKey} เวลา ${evaluation.thailandTimeText} น. (UTC+7)`,
    `━━━━━━━━━━━━━━━━━━`,
    `🏅 <b>ราคาทองไทย ME GOLD ประมาณ:</b> <b>${formatThaiCurrency(evaluation.thaiGoldPrice)} บาท</b>`,
    `💵 <b>XAUUSD Spot:</b> $${evaluation.xauUsdPrice.toFixed(2)}`,
    `💱 <b>USD/THB:</b> ${evaluation.usdThbRate.toFixed(3)} บาท (ตัวคูณ ${settings.multiplier})`,
    `━━━━━━━━━━━━━━━━━━`,
    `🧭 <b>โครงสร้างเทรนด์ & อินดิเคเตอร์ (1H):</b>`,
    `• แนวโน้มใหญ่: ${evaluation.filters.majorTrend.passed ? 'PASS (ขาขึ้นใหญ่)' : 'BLOCK (ยังไม่เข้าขาขึ้นใหญ่)'}`,
    `• EMA 50: $${evaluation.ema50.toFixed(2)} | EMA 200: $${evaluation.ema200.toFixed(2)}`,
    `• RSI (14): ${evaluation.rsiPrev.toFixed(1)} → ${evaluation.rsiCurr.toFixed(1)}`,
    `• BB (20,2): ล่าง $${evaluation.bbLower.toFixed(2)} | กลาง $${evaluation.bbMiddle.toFixed(2)} | บน $${evaluation.bbUpper.toFixed(2)}`,
    `━━━━━━━━━━━━━━━━━━`,
    `✅ <i>ระบบสแกนอัตโนมัติพร้อมทำงานช่วง ${formatMinutesToHHMM(settings.primeStartMinutes)} - ${formatMinutesToHHMM(settings.primeEndMinutes)} น.</i>`
  ].join('\n');
}

export function formatTelegramTestMessage(params: {
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
}): string {
  const { evaluation, settings } = params;
  return [
    `🔔 <b>ทดสอบการเชื่อมต่อ Telegram — ME GOLD 96.5% Scanner (1H)</b>`,
    `━━━━━━━━━━━━━━━━━━`,
    `🏅 ราคาทองไทยประมาณ: <b>${formatThaiCurrency(evaluation.thaiGoldPrice)} บาท</b>`,
    `💵 XAUUSD: $${evaluation.xauUsdPrice.toFixed(2)} | USD/THB: ${evaluation.usdThbRate.toFixed(3)}`,
    `📐 ตัวคูณสูตร: ${settings.multiplier}`,
    `🕒 เวลาไทย: ${evaluation.thailandDateKey} ${evaluation.thailandTimeText} น.`,
    `✅ การเชื่อมต่อ Bot Token และ Chat ID ใช้งานได้ปกติ`
  ].join('\n');
}

export function playSignalChime(type: 'BUY' | 'SELL' | 'INFO') {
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
    if (type === 'BUY') {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.12);
    } else if (type === 'SELL') {
      osc.frequency.setValueAtTime(780, now);
      osc.frequency.setValueAtTime(520, now + 0.12);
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
