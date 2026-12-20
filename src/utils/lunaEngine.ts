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

export const LUNA_TREND_BUFFER_PCT = 1.5; // +/- 1.5% distance from EMA 200
export const LUNA_RSI_DIP_MAX = 45; // RSI < 45 then bouncing up
export const LUNA_RSI_SELL_MIN = 75; // RSI >= 75 extreme take profit
export const LUNA_SELL_BREAKDOWN_VOL_MULT = 1.5; // Price < EMA 50 with Volume >= 1.5x SMA20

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

export function calculateLunaAtrSeries(candles: LunaCandle[], period = 14): Array<number | null> {
  const result: Array<number | null> = new Array(candles.length).fill(null);
  if (candles.length <= period || period <= 0) return result;

  const trueRanges: number[] = new Array(candles.length).fill(0);
  trueRanges[0] = candles[0].high - candles[0].low;
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - prevClose),
      Math.abs(candles[i].low - prevClose)
    );
    trueRanges[i] = tr;
  }

  let sum = 0;
  for (let i = 1; i <= period; i++) {
    sum += trueRanges[i];
  }
  let atr = sum / period;
  result[period] = atr;

  for (let i = period + 1; i < candles.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    result[i] = atr;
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
    atr14: calculateLunaAtrSeries(candles, 14),
    volSma20: calculateVolumeSmaSeries(volumes, 20)
  };
}

export function calculateLunaTradePlan(entry: number, atr14: number): LunaTradePlan {
  const safeEntry = entry > 0 ? entry : 0;
  const safeAtr = atr14 > 0 ? atr14 : safeEntry * 0.015;

  const tp1 = safeEntry + 1.5 * safeAtr;
  const tp2 = safeEntry + 3.0 * safeAtr;
  const sl = Math.max(0, safeEntry - 1.5 * safeAtr);

  const tp1Pct = safeEntry > 0 ? ((tp1 - safeEntry) / safeEntry) * 100 : 0;
  const tp2Pct = safeEntry > 0 ? ((tp2 - safeEntry) / safeEntry) * 100 : 0;
  const slPct = safeEntry > 0 ? ((sl - safeEntry) / safeEntry) * 100 : 0;

  return {
    entry: safeEntry,
    tp1,
    tp2,
    sl,
    atr14: safeAtr,
    tp1Pct,
    tp2Pct,
    slPct
  };
}

export function evaluateBitkubLuna4H(params: {
  candles: LunaCandle[];
  liveLastPrice?: number;
  lastAlertKey?: string;
}): LunaEvaluation {
  const { candles, liveLastPrice = 0, lastAlertKey = '' } = params;

  // Align latest bar close with live ticker if available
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

  const hasEnough =
    n >= 201 &&
    series.ema200[n - 1] !== null &&
    series.ema50[n - 1] !== null &&
    series.ema50[n - 2] !== null &&
    series.ema20[n - 1] !== null &&
    series.ema20[n - 2] !== null &&
    series.rsi14[n - 1] !== null &&
    series.rsi14[n - 2] !== null &&
    series.atr14[n - 1] !== null &&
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
      ema20Prev: 0,
      ema50: 0,
      ema50Prev: 0,
      ema200: 0,
      distanceFromEma200Pct: 0,
      rsiPrev: 50,
      rsiCurr: 50,
      atr14: 0,
      currentVolume: 0,
      volumeSma20: 0,
      volumeRatio: 0,
      trendState: 'SIDEWAYS',
      trendLabel: 'กำลังโหลดข้อมูลเทรนด์ 4H...',
      trendShortLabel: 'กำลังโหลด',
      ema20CrossUpEma50: false,
      rsiDipBounce: false,
      volumeAboveAvg: false,
      rsiOverboughtSell: false,
      ema50BreakdownSell: false,
      signal: 'NONE',
      signalHeadline: 'กำลังโหลดข้อมูล LUNA/THB (4H)',
      signalReason: 'รอรับแท่งเทียน 4H ย้อนหลังครบ 250 แท่งจาก Bitkub',
      alertKey: '',
      duplicateBlocked: false,
      tradePlan: calculateLunaTradePlan(lastPrice, 0),
      filters: {
        majorTrend: waiting('majorTrend', '1. เทรนด์ใหญ่ (EMA 50 / EMA 200 ±1.5%)'),
        buyTrigger: waiting('buyTrigger', '2. จุดเข้าซื้อ 4H (EMA 20×50 / RSI < 45)'),
        volumeConfirm: waiting('volumeConfirm', '3. ยืนยันแรงซื้อขาย (Volume vs SMA 20)'),
        sellTrigger: waiting('sellTrigger', '4. เงื่อนไขขายทำกำไร (RSI ≥ 75 / หลุด EMA 50)')
      },
      series
    };
  }

  const currBar = alignedCandles[n - 1];
  const ema20 = series.ema20[n - 1] as number;
  const ema20Prev = series.ema20[n - 2] as number;
  const ema50 = series.ema50[n - 1] as number;
  const ema50Prev = series.ema50[n - 2] as number;
  const ema200 = series.ema200[n - 1] as number;
  const rsiCurr = series.rsi14[n - 1] as number;
  const rsiPrev = series.rsi14[n - 2] as number;
  const atr14 = series.atr14[n - 1] as number;
  const volumeSma20 = series.volSma20[n - 1] as number;
  const currentVolume = currBar.volume;
  const volumeRatio = volumeSma20 > 0 ? currentVolume / volumeSma20 : 0;

  const distanceFromEma200Pct = ema200 > 0 ? ((lastPrice - ema200) / ema200) * 100 : 0;

  // 1) Strict Major Trend Filter:
  //    Strong Uptrend: Price > EMA200 by >= +1.5% AND EMA50 > EMA200
  //    Strong Downtrend: Price < EMA200 by <= -1.5% AND EMA50 < EMA200
  let trendState: LunaTrendState = 'SIDEWAYS';
  let trendLabel = 'พักตัวออกข้าง — งดเทรด (Sideways / ชนแนวเส้น)';
  let trendShortLabel = 'พักตัวออกข้าง-งดเทรด';

  if (distanceFromEma200Pct >= LUNA_TREND_BUFFER_PCT && ema50 > ema200) {
    trendState = 'STRONG_UPTREND';
    trendLabel = 'ขาขึ้นใหญ่แข็งแกร่ง (EMA50 > EMA200)';
    trendShortLabel = 'ขาขึ้นใหญ่ (เหนือ EMA 200)';
  } else if (distanceFromEma200Pct <= -LUNA_TREND_BUFFER_PCT && ema50 < ema200) {
    trendState = 'STRONG_DOWNTREND';
    trendLabel = 'ขาลงใหญ่ (EMA50 < EMA200)';
    trendShortLabel = 'ขาลงใหญ่ (ใต้ EMA 200)';
  }

  // 2) Signal 1 (BUY):
  //    MUST be Strong Uptrend + (EMA20 crosses up above EMA50 OR RSI14 < 45 and bouncing up) + Volume > SMA20
  const ema20CrossUpEma50 = ema20Prev <= ema50Prev && ema20 > ema50;
  const rsiDipBounce = rsiPrev < LUNA_RSI_DIP_MAX && rsiCurr > rsiPrev;
  const volumeAboveAvg = volumeSma20 > 0 && currentVolume > volumeSma20;
  const buyConditionMet =
    trendState === 'STRONG_UPTREND' && (ema20CrossUpEma50 || rsiDipBounce) && volumeAboveAvg;

  // 3) Signal 2 (SELL / TAKE PROFIT):
  //    RSI14 >= 75 OR (Price < EMA50 AND Selling Volume >= 1.5x SMA20)
  const rsiOverboughtSell = rsiCurr >= LUNA_RSI_SELL_MIN;
  const isSellingPressure = currBar.close < currBar.open || lastPrice < prevClose;
  const ema50BreakdownSell =
    lastPrice < ema50 && volumeRatio >= LUNA_SELL_BREAKDOWN_VOL_MULT && isSellingPressure;
  const sellConditionMet = rsiOverboughtSell || ema50BreakdownSell;

  let signal: LunaSignalDirection = 'NONE';
  let signalHeadline = 'รอสัญญาณ — ยังไม่เข้าเงื่อนไขเทรนด์ใหญ่ 4H';
  let signalReason =
    trendState === 'STRONG_UPTREND'
      ? 'อยู่ในขาขึ้นใหญ่แล้ว รอ EMA 20 ตัดขึ้น EMA 50 หรือ RSI < 45 เด้งกลับพร้อม Volume > 1.0 เท่า'
      : trendState === 'STRONG_DOWNTREND'
      ? 'อยู่ในขาลงใหญ่ (ใต้ EMA 200) งดเข้าซื้อจนกว่าโครงสร้างจะกลับตัวเหนือ EMA 200 ≥ +1.5%'
      : 'ราคาพักตัวออกข้างหรือแกว่งใกล้เส้น EMA 200 (±1.5%) ระบบกรองงดเทรดเพื่อกันสัญญาณหลอก';

  if (sellConditionMet) {
    signal = 'SELL';
    signalHeadline = '🔴 แจ้งเตือนขายทำกำไร LUNA/THB (SELL / TAKE PROFIT)';
    const reasons: string[] = [];
    if (rsiOverboughtSell) reasons.push(`RSI (14) พุ่งแตะ ${rsiCurr.toFixed(1)} (≥ ${LUNA_RSI_SELL_MIN})`);
    if (ema50BreakdownSell) {
      reasons.push(
        `ราคาหลุดใต้ EMA 50 (${formatLunaPrice(ema50)}) พร้อม Volume ${volumeRatio.toFixed(2)} เท่า (≥ 1.5x)`
      );
    }
    signalReason = reasons.join(' + ');
  } else if (buyConditionMet) {
    signal = 'BUY';
    signalHeadline = '🟢 แจ้งเตือนเข้าซื้อ LUNA/THB (BUY SIGNAL)';
    const reasons: string[] = ['Strong Uptrend (เหนือ EMA 200 ≥ +1.5% & EMA50 > EMA200)'];
    if (ema20CrossUpEma50) reasons.push('EMA 20 ตัดขึ้นเหนือ EMA 50');
    if (rsiDipBounce) {
      reasons.push(`RSI (14) ย่อต่ำกว่า ${LUNA_RSI_DIP_MAX} แล้วเด้งกลับ (${rsiPrev.toFixed(1)} → ${rsiCurr.toFixed(1)})`);
    }
    reasons.push(`Volume ${volumeRatio.toFixed(2)} เท่าของค่าเฉลี่ย 20 แท่ง`);
    signalReason = reasons.join(' · ');
  }

  const alertKey = signal !== 'NONE' ? `LUNA_4H_${signal}_${currBar.time}` : '';
  const duplicateBlocked = Boolean(alertKey && lastAlertKey === alertKey);
  const tradePlan = calculateLunaTradePlan(lastPrice, atr14);

  const filters: LunaEvaluation['filters'] = {
    majorTrend: {
      key: 'majorTrend',
      title: '1. เทรนด์ใหญ่ 4H (EMA 50 / EMA 200 ±1.5%)',
      passed: trendState === 'STRONG_UPTREND',
      tone:
        trendState === 'STRONG_UPTREND'
          ? 'emerald'
          : trendState === 'STRONG_DOWNTREND'
          ? 'rose'
          : 'amber',
      summary: trendShortLabel,
      detail: `ห่าง EMA 200 ${distanceFromEma200Pct >= 0 ? '+' : ''}${distanceFromEma200Pct.toFixed(2)}% · EMA50 ${ema50 > ema200 ? '>' : '≤'} EMA200`
    },
    buyTrigger: {
      key: 'buyTrigger',
      title: '2. จุดเข้าซื้อ 4H (EMA 20×50 / RSI < 45)',
      passed: ema20CrossUpEma50 || rsiDipBounce,
      tone: ema20CrossUpEma50 || rsiDipBounce ? 'emerald' : 'slate',
      summary: ema20CrossUpEma50
        ? 'EMA 20 ตัดขึ้น EMA 50'
        : rsiDipBounce
        ? `RSI เด้งกลับ (${rsiPrev.toFixed(1)} → ${rsiCurr.toFixed(1)})`
        : `RSI ${rsiPrev.toFixed(1)} → ${rsiCurr.toFixed(1)}`,
      detail: `EMA20 ${formatLunaPrice(ema20)} · EMA50 ${formatLunaPrice(ema50)}`
    },
    volumeConfirm: {
      key: 'volumeConfirm',
      title: '3. ปริมาณซื้อขาย (Volume vs SMA 20)',
      passed: volumeAboveAvg,
      tone: volumeRatio >= 1.5 ? 'emerald' : volumeAboveAvg ? 'emerald' : 'slate',
      summary: `${volumeRatio.toFixed(2)} เท่าของค่าเฉลี่ย`,
      detail: `Vol ${formatCompactVolume(currentVolume)} / SMA20 ${formatCompactVolume(volumeSma20)}`
    },
    sellTrigger: {
      key: 'sellTrigger',
      title: '4. จุดขายทำกำไร (RSI ≥ 75 / หลุด EMA 50)',
      passed: sellConditionMet,
      tone: sellConditionMet ? 'rose' : rsiCurr >= 68 ? 'amber' : 'slate',
      summary: rsiOverboughtSell
        ? `RSI Overbought ${rsiCurr.toFixed(1)} ≥ 75`
        : ema50BreakdownSell
        ? `หลุด EMA 50 + Vol ${volumeRatio.toFixed(2)}x`
        : `ปกติ (RSI ${rsiCurr.toFixed(1)})`,
      detail: `เตือนขายเมื่อ RSI ≥ 75 หรือหลุด EMA 50 + Vol ≥ 1.5x`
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
    ema20Prev,
    ema50,
    ema50Prev,
    ema200,
    distanceFromEma200Pct,
    rsiPrev,
    rsiCurr,
    atr14,
    currentVolume,
    volumeSma20,
    volumeRatio,
    trendState,
    trendLabel,
    trendShortLabel,
    ema20CrossUpEma50,
    rsiDipBounce,
    volumeAboveAvg,
    rsiOverboughtSell,
    ema50BreakdownSell,
    signal,
    signalHeadline,
    signalReason,
    alertKey,
    duplicateBlocked,
    tradePlan,
    filters,
    series
  };
}

export function formatTelegramLunaMessage(params: {
  evaluation: LunaEvaluation;
  direction?: 'BUY' | 'SELL';
  isManualTest?: boolean;
}): string {
  const { evaluation, isManualTest = false } = params;
  const activeDirection: 'BUY' | 'SELL' =
    params.direction || (evaluation.signal === 'SELL' ? 'SELL' : 'BUY');

  const actionLine =
    activeDirection === 'BUY' ? '🟢 เข้าซื้อทันที (BUY)' : '🔴 ขายทำกำไร (SELL)';

  const thTime = getThailandTimeInfo();
  const { tradePlan } = evaluation;

  return [
    `🚨 <b>สัญญาณเทรด LUNA/THB (เทรนด์ใหญ่ 4H)</b>` + (isManualTest ? ' <i>[ทดสอบ]</i>' : ''),
    `คำสั่ง: <b>${actionLine}</b>`,
    `💰 ราคาล่าสุด: <b>${formatLunaPrice(evaluation.lastPrice)} THB</b>`,
    `🧭 เทรนด์หลัก: <b>${evaluation.trendLabel}</b>`,
    `📊 ค่า RSI (14): <b>${evaluation.rsiCurr.toFixed(2)}</b> | Volume: <b>${evaluation.volumeRatio.toFixed(2)}</b> เท่า`,
    `🎯 <b>แผนการเทรดแนะนำ:</b>`,
    `• จุดเข้าซื้อ: <b>${formatLunaPrice(tradePlan.entry)} THB</b>`,
    `• เป้าขาย 1 (TP1): <b>${formatLunaPrice(tradePlan.tp1)} THB</b> (+${tradePlan.tp1Pct.toFixed(2)}%)`,
    `• เป้าขาย 2 (TP2): <b>${formatLunaPrice(tradePlan.tp2)} THB</b> (+${tradePlan.tp2Pct.toFixed(2)}%)`,
    `• จุดตัดขาดทุน (SL): <b>${formatLunaPrice(tradePlan.sl)} THB</b> (${tradePlan.slPct.toFixed(2)}%)`,
    `━━━━━━━━━━━━━━━━━━`,
    `📌 <i>เหตุผล: ${evaluation.signalReason}</i>`,
    `⏱ <i>Bitkub 4H · ${thTime.dateKey} ${thTime.timeText} น. (ATR 14: ${formatLunaPrice(tradePlan.atr14)})</i>`
  ].join('\n');
}
