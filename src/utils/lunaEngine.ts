import type {
  LunaCandle,
  LunaEvaluation,
  LunaFilterCheck,
  LunaIndicatorSeries,
  LunaSignalDirection,
  LunaTradePlan,
  LunaTrendState
} from '../types/luna';
import { getThailandTimeInfo } from './meGoldEngine';

export const LUNA_TREND_BUFFER_PCT = 1.5; // Price >= +1.5% above 4H EMA 200
export const LUNA_RSI_MIN_BUY = 55; // RSI (14) > 55 momentum confirmation
export const LUNA_VOLUME_SURGE_MULT = 1.2; // Volume > 1.2x SMA 20
export const LUNA_SINGLE_TP_PCT = 25; // Single TP = Entry * 1.25 (+25%), No SL
export const LUNA_COOLDOWN_HOURS = 24; // 24-hour anti-spam cooldown (resets if price drops below EMA 200)

export function formatLunaPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0.000000';
  return value.toFixed(6);
}

export function formatCompactVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '0';
  if (vol >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(2)}B`;
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
  return vol.toFixed(0);
}

export function formatLunaCooldownRemaining(remainingMs: number): string {
  if (remainingMs <= 0) return 'พร้อมส่งสัญญาณ';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `เหลือ ${hours} ชม. ${minutes} นาที`;
  return `เหลือ ${minutes} นาที`;
}

export function calculateLunaEmaSeries(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return result;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let ema = sum / period;
  result[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = (values[i] - ema) * k + ema;
    result[i] = ema;
  }
  return result;
}

export function calculateLunaRsiSeries(closes: number[], period = 14): Array<number | null> {
  const result: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period || period <= 0) return result;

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

export function calculateVolumeSmaSeries(volumes: number[], period = 20): Array<number | null> {
  const result: Array<number | null> = new Array(volumes.length).fill(null);
  if (volumes.length < period || period <= 0) return result;

  let running = 0;
  for (let i = 0; i < volumes.length; i++) {
    running += volumes[i];
    if (i >= period) {
      running -= volumes[i - period];
    }
    if (i >= period - 1) {
      result[i] = running / period;
    }
  }
  return result;
}

export function buildLunaIndicatorSeries(candles: LunaCandle[]): LunaIndicatorSeries {
  const closes = candles.map(c => c.close);
  const volumes = candles.map(c => c.volume);
  return {
    ema20: calculateLunaEmaSeries(closes, 20),
    ema50: calculateLunaEmaSeries(closes, 50),
    ema200: calculateLunaEmaSeries(closes, 200),
    rsi14: calculateLunaRsiSeries(closes, 14),
    volSma20: calculateVolumeSmaSeries(volumes, 20)
  };
}

// Spot Buy-Only Single TP Plan: TP = Entry * 1.25 (+25%), NO Stop Loss (Hold Spot)
export function calculateLunaTradePlan(entry: number): LunaTradePlan {
  const safeEntry = entry > 0 ? entry : 0;
  const tp = safeEntry * (1 + LUNA_SINGLE_TP_PCT / 100);

  return {
    entry: safeEntry,
    tp,
    tpDiff: tp - safeEntry,
    tpPct: LUNA_SINGLE_TP_PCT
  };
}

export function evaluateBitkubLuna4H(params: {
  candles: LunaCandle[];
  liveLastPrice?: number;
  lastBuyAlertAt?: number;
  cooldownHours?: number;
  nowMs?: number;
}): LunaEvaluation {
  const {
    candles,
    liveLastPrice = 0,
    lastBuyAlertAt = 0,
    cooldownHours = LUNA_COOLDOWN_HOURS,
    nowMs = Date.now()
  } = params;

  const alignedCandles =
    candles.length > 0 && liveLastPrice > 0
      ? candles.map((c, idx) =>
          idx === candles.length - 1
            ? {
                ...c,
                close: liveLastPrice,
                high: Math.max(c.high, liveLastPrice),
                low: Math.min(c.low, liveLastPrice)
              }
            : c
        )
      : candles;

  const series = buildLunaIndicatorSeries(alignedCandles);
  const n = alignedCandles.length;
  const lastPrice =
    liveLastPrice > 0 ? liveLastPrice : n > 0 ? alignedCandles[n - 1].close : 0;
  const prevClose = n >= 2 ? alignedCandles[n - 2].close : lastPrice;
  const change4H = n >= 2 ? lastPrice - prevClose : 0;
  const change4HPct = n >= 2 && prevClose > 0 ? (change4H / prevClose) * 100 : 0;

  const cooldownMs = Math.max(0, cooldownHours) * 60 * 60 * 1000;
  const elapsedMs = lastBuyAlertAt > 0 ? nowMs - lastBuyAlertAt : Number.MAX_SAFE_INTEGER;
  const cooldownActiveRaw = lastBuyAlertAt > 0 && elapsedMs < cooldownMs;
  const cooldownRemainingMsRaw = cooldownActiveRaw ? Math.max(0, cooldownMs - elapsedMs) : 0;

  const hasEnough =
    n >= 201 &&
    series.ema200[n - 1] !== null &&
    series.ema50[n - 1] !== null &&
    series.ema20[n - 1] !== null &&
    series.rsi14[n - 1] !== null &&
    series.rsi14[n - 2] !== null &&
    series.volSma20[n - 1] !== null;

  if (!hasEnough) {
    const waiting = (key: LunaFilterCheck['key'], title: string): LunaFilterCheck => ({
      key,
      title,
      passed: false,
      tone: 'slate',
      summary: 'กำลังโหลดข้อมูล Bitkub 4H',
      detail: `โหลดแล้ว ${n} แท่ง (ต้องการ ≥ 201 แท่งเพื่อคำนวณ EMA 200)`
    });

    return {
      ready: false,
      barsCount: n,
      evaluatedBarTime: n > 0 ? alignedCandles[n - 1].time : 0,
      lastPrice,
      change4H,
      change4HPct,
      ema20: 0,
      ema50: 0,
      ema200: 0,
      distanceFromEma200Pct: 0,
      isBelowEma200: false,
      rsiPrev: 50,
      rsiCurr: 50,
      currentVolume: 0,
      volumeSma20: 0,
      volumeRatio: 0,
      trendState: 'SIDEWAYS',
      trendLabel: 'กำลังโหลดข้อมูลเทรนด์ 4H...',
      trendShortLabel: 'กำลังโหลด',
      priceAboveEma200Passed: false,
      bullishEmaAlignPassed: false,
      rsiMomentumPassed: false,
      volumeSurgePassed: false,
      allBuyConditionsMet: false,
      signal: 'NONE',
      autoAlertReady: false,
      signalHeadline: 'กำลังโหลดข้อมูล LUNA/THB (4H)',
      signalReason: 'รอรับแท่งเทียน 4H ย้อนหลังครบ 250 แท่งจาก Bitkub',
      cooldownActive: cooldownActiveRaw,
      cooldownRemainingMs: cooldownRemainingMsRaw,
      tradePlan: calculateLunaTradePlan(lastPrice),
      filters: {
        priceAboveEma200: waiting('priceAboveEma200', '1. ราคาเหนือ EMA 200 (≥ +1.5%)'),
        bullishEmaAlign: waiting('bullishEmaAlign', '2. โครงสร้างขาขึ้น (EMA 20 > 50 > 200)'),
        rsiMomentum: waiting('rsiMomentum', '3. โมเมนตัม RSI (14) > 55'),
        volumeSurge: waiting('volumeSurge', '4. ปริมาณซื้อขาย (Volume > 1.2x SMA 20)')
      },
      series
    };
  }

  const currBar = alignedCandles[n - 1];
  const ema20 = series.ema20[n - 1] as number;
  const ema50 = series.ema50[n - 1] as number;
  const ema200 = series.ema200[n - 1] as number;
  const rsiCurr = series.rsi14[n - 1] as number;
  const rsiPrev = series.rsi14[n - 2] as number;
  const volumeSma20 = series.volSma20[n - 1] as number;
  const currentVolume = currBar.volume;
  const volumeRatio = volumeSma20 > 0 ? currentVolume / volumeSma20 : 0;

  const distanceFromEma200Pct = ema200 > 0 ? ((lastPrice - ema200) / ema200) * 100 : 0;
  const isBelowEma200 = lastPrice < ema200;

  // Anti-spam cooldown automatically resets if price resets below EMA 200 (new trend cycle)
  const cooldownActive = !isBelowEma200 && cooldownActiveRaw;
  const cooldownRemainingMs = cooldownActive ? cooldownRemainingMsRaw : 0;

  // Strict 4 Major Uptrend Buy Conditions:
  // 1) Price >= +1.5% above 4H EMA 200
  // 2) Bullish EMA alignment (EMA 20 > EMA 50 > EMA 200)
  // 3) RSI (14) > 55
  // 4) Volume > 1.2x SMA 20
  const priceAboveEma200Passed = distanceFromEma200Pct >= LUNA_TREND_BUFFER_PCT;
  const bullishEmaAlignPassed = ema20 > ema50 && ema50 > ema200;
  const rsiMomentumPassed = rsiCurr > LUNA_RSI_MIN_BUY;
  const volumeSurgePassed = volumeSma20 > 0 && volumeRatio > LUNA_VOLUME_SURGE_MULT;

  const allBuyConditionsMet =
    priceAboveEma200Passed &&
    bullishEmaAlignPassed &&
    rsiMomentumPassed &&
    volumeSurgePassed;

  // Major Trend State Classification
  let trendState: LunaTrendState = 'SIDEWAYS';
  let trendLabel = 'พักตัวออกข้าง — เงียบอัตโนมัติ (No Buy Signal)';
  let trendShortLabel = 'พักตัวออกข้าง (No Buy)';

  if (priceAboveEma200Passed && bullishEmaAlignPassed) {
    trendState = 'STRONG_UPTREND';
    trendLabel = 'ขาขึ้นใหญ่แข็งแกร่ง (EMA20 > EMA50 > EMA200)';
    trendShortLabel = 'ขาขึ้นใหญ่ (เหนือ EMA 200)';
  } else if (isBelowEma200) {
    trendState = 'STRONG_DOWNTREND';
    trendLabel = 'รอกลับตัวเป็นขาขึ้น (No Buy Signal)';
    trendShortLabel = 'รอกลับตัวเป็นขาขึ้น (No Buy Signal)';
  }

  // Strict Silent Mode: signal is ONLY 'BUY' when all 4 Major Uptrend conditions pass
  const signal: LunaSignalDirection = allBuyConditionsMet ? 'BUY' : 'NONE';
  const autoAlertReady = allBuyConditionsMet && !cooldownActive;

  let signalHeadline = 'โหมดเงียบ — รอครบเงื่อนไขขาขึ้นใหญ่ (No Buy Signal)';
  let signalReason =
    'ยังไม่ครบเงื่อนไขทั้ง 4 ข้อ (ระบบสแกนอัตโนมัติจะเงียบไม่ส่งข้อความซ้ำจนกว่าจะผ่านครบทุกข้อ)';

  if (allBuyConditionsMet) {
    signalHeadline = cooldownActive
      ? '🟢 ผ่านเงื่อนไข BUY ครบ 4 ข้อ (อยู่ใน Cooldown 24 ชม.)'
      : '🟢 สัญญาณเข้าซื้อ Spot รอบใหญ่ LUNA/THB (MAJOR BUY)';
    signalReason = `ราคาเหนือ EMA 200 (+${distanceFromEma200Pct.toFixed(2)}%) · EMA20 > EMA50 > EMA200 · RSI ${rsiCurr.toFixed(1)} (> 55) · Volume ${volumeRatio.toFixed(2)}x (> 1.2x)`;
  } else if (isBelowEma200) {
    signalHeadline = 'รอกลับตัวเป็นขาขึ้น (No Buy Signal)';
    signalReason = `ราคาปัจจุบัน (${formatLunaPrice(lastPrice)} THB) อยู่ใต้ EMA 200 (${formatLunaPrice(ema200)} THB) · โหมดเงียบอัตโนมัติไม่ส่งข้อความจนกว่าจะกลับตัวเป็นขาขึ้นครบทั้ง 4 ข้อ`;
  } else if (trendState === 'STRONG_UPTREND') {
    signalHeadline = 'ขาขึ้นใหญ่แล้ว — รอ RSI > 55 และ Volume > 1.2x';
    signalReason = `ผ่านโครงสร้างขาขึ้นแล้ว แต่ยังไม่ครบแรงส่ง (RSI ${rsiCurr.toFixed(1)}/55 · Vol ${volumeRatio.toFixed(2)}x/1.2x) · โหมดเงียบอัตโนมัติ`;
  }

  const tradePlan = calculateLunaTradePlan(lastPrice);

  const filters: LunaEvaluation['filters'] = {
    priceAboveEma200: {
      key: 'priceAboveEma200',
      title: '1. ราคาเหนือ EMA 200 (≥ +1.5%)',
      passed: priceAboveEma200Passed,
      tone: priceAboveEma200Passed ? 'emerald' : isBelowEma200 ? 'amber' : 'slate',
      summary: `${distanceFromEma200Pct >= 0 ? '+' : ''}${distanceFromEma200Pct.toFixed(2)}% จาก EMA 200`,
      detail: `EMA 200: ${formatLunaPrice(ema200)} THB`
    },
    bullishEmaAlign: {
      key: 'bullishEmaAlign',
      title: '2. เรียงตัวขาขึ้น (EMA 20 > 50 > 200)',
      passed: bullishEmaAlignPassed,
      tone: bullishEmaAlignPassed ? 'emerald' : 'slate',
      summary: bullishEmaAlignPassed ? 'Bullish Alignment ครบชุด' : 'ยังไม่เรียงตัวขาขึ้น',
      detail: `EMA20 ${formatLunaPrice(ema20)} · EMA50 ${formatLunaPrice(ema50)}`
    },
    rsiMomentum: {
      key: 'rsiMomentum',
      title: '3. โมเมนตัม RSI (14) > 55',
      passed: rsiMomentumPassed,
      tone: rsiMomentumPassed ? 'emerald' : 'slate',
      summary: `RSI (14): ${rsiCurr.toFixed(2)}`,
      detail: rsiMomentumPassed ? 'ผ่านเกณฑ์แรงส่งขาขึ้น (> 55)' : `รอ RSI (14) สูงกว่า ${LUNA_RSI_MIN_BUY}`
    },
    volumeSurge: {
      key: 'volumeSurge',
      title: '4. ปริมาณซื้อขาย (Volume > 1.2x)',
      passed: volumeSurgePassed,
      tone: volumeSurgePassed ? 'emerald' : 'slate',
      summary: `${volumeRatio.toFixed(2)} เท่าของ SMA 20`,
      detail: `Vol ${formatCompactVolume(currentVolume)} / SMA20 ${formatCompactVolume(volumeSma20)}`
    }
  };

  return {
    ready: true,
    barsCount: n,
    evaluatedBarTime: currBar.time,
    lastPrice,
    change4H,
    change4HPct,
    ema20,
    ema50,
    ema200,
    distanceFromEma200Pct,
    isBelowEma200,
    rsiPrev,
    rsiCurr,
    currentVolume,
    volumeSma20,
    volumeRatio,
    trendState,
    trendLabel,
    trendShortLabel,
    priceAboveEma200Passed,
    bullishEmaAlignPassed,
    rsiMomentumPassed,
    volumeSurgePassed,
    allBuyConditionsMet,
    signal,
    autoAlertReady,
    signalHeadline,
    signalReason,
    cooldownActive,
    cooldownRemainingMs,
    tradePlan,
    filters,
    series
  };
}

export function formatTelegramLunaMessage(params: {
  evaluation: LunaEvaluation;
  isManualTest?: boolean;
}): string {
  const { evaluation, isManualTest = false } = params;
  const thTime = getThailandTimeInfo();
  const { tradePlan } = evaluation;

  const statusLine =
    evaluation.signal === 'BUY'
      ? 'คำสั่ง: <b>🟢 เข้าซื้อทันที (SPOT BUY)</b>'
      : evaluation.isBelowEma200
      ? 'สถานะ: <b>⏳ รอกลับตัวเป็นขาขึ้น (No Buy Signal)</b>'
      : 'สถานะ: <b>⏳ โหมดเงียบ — รอครบเงื่อนไขขาขึ้นใหญ่ (No Buy Signal)</b>';

  return [
    `🚨 <b>สัญญาณเทรด LUNA/THB (เทรนด์ใหญ่ 4H · Spot Buy-Only)</b>` +
      (isManualTest ? ' <i>[ทดสอบ]</i>' : ''),
    statusLine,
    `💰 ราคาล่าสุด: <b>${formatLunaPrice(evaluation.lastPrice)} THB</b>`,
    `🧭 เทรนด์หลัก: <b>${evaluation.trendLabel}</b>`,
    `📊 ค่า RSI (14): <b>${evaluation.rsiCurr.toFixed(2)}</b> | Volume: <b>${evaluation.volumeRatio.toFixed(2)}</b> เท่า`,
    `🎯 <b>แผนถือ Spot ทำกำไร (TP เดียว +${tradePlan.tpPct}% · ไม่มี SL):</b>`,
    `• จุดเข้าซื้อ (Entry): <b>${formatLunaPrice(tradePlan.entry)} THB</b>`,
    `• เป้าขายทำกำไร (TP +${tradePlan.tpPct}%): <b>${formatLunaPrice(tradePlan.tp)} THB</b>`,
    `• Stop Loss (SL): <b>ไม่มี SL (ถือ Spot)</b>`,
    `━━━━━━━━━━━━━━━━━━`,
    `📌 <i>รายละเอียด: ${evaluation.signalReason}</i>`,
    `⏱ <i>Bitkub 4H · ${thTime.dateKey} ${thTime.timeText} น. (EMA200: ${formatLunaPrice(evaluation.ema200)} THB · Cooldown ${LUNA_COOLDOWN_HOURS} ชม.)</i>`
  ].join('\n');
}
