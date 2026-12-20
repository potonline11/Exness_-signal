import {
  calculateEMA,
  calculateRSI,
  calculateSMA,
  formatLunaPrice
} from '../cron-luna.js';
import { fetchBitkubLuna4HData } from '../market/bitkub-luna.js';
import {
  dispatchTelegramSend,
  getEnvTelegramCredentials,
  getMergedRequestParams,
  getThailandTimeInfo,
  sanitizeErrorMessage,
  verifyCronSecret
} from './scan.js';

const LUNA_TREND_BUFFER_PCT = 1.5;
const LUNA_RSI_MIN_BUY = 55;
const LUNA_VOLUME_SURGE_MULT = 1.2;
const LUNA_SINGLE_TP_PCT = 25;
const LUNA_COOLDOWN_HOURS = 24;
const LUNA_COOLDOWN_MS = LUNA_COOLDOWN_HOURS * 60 * 60 * 1000;

let lastLunaBuyAlertAt = 0;

function evaluateLuna4HLive(candles, liveLastPrice, lastBuyAlertAt, nowMs = Date.now()) {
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

  const n = alignedCandles.length;
  const lastPrice =
    liveLastPrice > 0 ? liveLastPrice : n > 0 ? alignedCandles[n - 1].close : 0;

  const closes = alignedCandles.map((c) => c.close);
  const volumes = alignedCandles.map((c) => c.volume);

  const ema20Arr = calculateEMA(closes, 20);
  const ema50Arr = calculateEMA(closes, 50);
  const ema200Arr = calculateEMA(closes, 200);
  const rsi14Arr = calculateRSI(closes, 14);
  const volSma20Arr = calculateSMA(volumes, 20);

  const entry = Number.isFinite(lastPrice) && lastPrice > 0 ? lastPrice : 0;
  const tp = entry * (1 + LUNA_SINGLE_TP_PCT / 100);
  const tradePlan = {
    entry,
    tp,
    tpDiff: tp - entry,
    tpPct: LUNA_SINGLE_TP_PCT
  };

  const hasEnough =
    n >= 201 &&
    ema200Arr[n - 1] !== null &&
    ema50Arr[n - 1] !== null &&
    ema20Arr[n - 1] !== null &&
    rsi14Arr[n - 1] !== null &&
    rsi14Arr[n - 2] !== null &&
    volSma20Arr[n - 1] !== null;

  const elapsedMs = lastBuyAlertAt > 0 ? nowMs - lastBuyAlertAt : Number.MAX_SAFE_INTEGER;
  const cooldownActiveRaw = lastBuyAlertAt > 0 && elapsedMs < LUNA_COOLDOWN_MS;
  const cooldownRemainingMsRaw = cooldownActiveRaw ? Math.max(0, LUNA_COOLDOWN_MS - elapsedMs) : 0;

  if (!hasEnough) {
    return {
      ready: false,
      barsCount: n,
      lastPrice,
      ema20: 0,
      ema50: 0,
      ema200: 0,
      distanceFromEma200Pct: 0,
      isBelowEma200: false,
      rsiPrev: 50,
      rsiCurr: 50,
      volumeRatio: 0,
      trendState: 'SIDEWAYS',
      trendLabel: 'กำลังโหลดข้อมูลเทรนด์ 4H...',
      priceAboveEma200Passed: false,
      bullishEmaAlignPassed: false,
      rsiMomentumPassed: false,
      volumeSurgePassed: false,
      allBuyConditionsMet: false,
      signal: 'NONE',
      autoAlertReady: false,
      signalReason: 'รอรับแท่งเทียน 4H ย้อนหลังครบ 250 แท่งจาก Bitkub',
      cooldownActive: cooldownActiveRaw,
      cooldownRemainingMs: cooldownRemainingMsRaw,
      tradePlan
    };
  }

  const currBar = alignedCandles[n - 1];
  const ema20 = ema20Arr[n - 1];
  const ema50 = ema50Arr[n - 1];
  const ema200 = ema200Arr[n - 1];
  const rsiCurr = rsi14Arr[n - 1];
  const rsiPrev = rsi14Arr[n - 2];
  const volumeSma20 = volSma20Arr[n - 1];
  const volumeRatio = volumeSma20 > 0 ? currBar.volume / volumeSma20 : 0;

  const distanceFromEma200Pct = ema200 > 0 ? ((lastPrice - ema200) / ema200) * 100 : 0;
  const isBelowEma200 = lastPrice < ema200;

  const cooldownActive = !isBelowEma200 && cooldownActiveRaw;
  const cooldownRemainingMs = cooldownActive ? cooldownRemainingMsRaw : 0;

  const priceAboveEma200Passed = distanceFromEma200Pct >= LUNA_TREND_BUFFER_PCT;
  const bullishEmaAlignPassed = ema20 > ema50 && ema50 > ema200;
  const rsiMomentumPassed = rsiCurr > LUNA_RSI_MIN_BUY;
  const volumeSurgePassed = volumeSma20 > 0 && volumeRatio > LUNA_VOLUME_SURGE_MULT;

  const allBuyConditionsMet =
    priceAboveEma200Passed &&
    bullishEmaAlignPassed &&
    rsiMomentumPassed &&
    volumeSurgePassed;

  let trendState = 'SIDEWAYS';
  let trendLabel = 'ไซด์เวย์ / รอเบรกเทรนด์ (Sideways / Wait)';
  if (priceAboveEma200Passed && bullishEmaAlignPassed) {
    trendState = 'STRONG_UPTREND';
    trendLabel = 'ขาขึ้นใหญ่ (Strong Uptrend)';
  } else if (isBelowEma200) {
    trendState = 'STRONG_DOWNTREND';
    trendLabel = 'ขาลง / ต่ำกว่า EMA 200 (รอกลับตัวเป็นขาขึ้น)';
  }

  const signal = allBuyConditionsMet ? 'BUY' : 'NONE';
  const autoAlertReady = allBuyConditionsMet && !cooldownActive;
  const signalReason = allBuyConditionsMet
    ? `ผ่านครบ 4 เงื่อนไขขาขึ้นใหญ่: สูงกว่า EMA 200 (+${distanceFromEma200Pct.toFixed(2)}%), EMA 20>50>200, RSI ${rsiCurr.toFixed(1)} > 55, Volume ${volumeRatio.toFixed(2)}x`
    : isBelowEma200
    ? `ราคาอยู่ต่ำกว่า EMA 200 (${distanceFromEma200Pct.toFixed(2)}%) — โหมดเงียบอัตโนมัติ (No Buy Signal)`
    : 'ยังไม่ผ่านครบทั้ง 4 เงื่อนไขขาขึ้นใหญ่ — โหมดเงียบอัตโนมัติ (No Buy Signal)';

  return {
    ready: true,
    barsCount: n,
    lastPrice,
    ema20,
    ema50,
    ema200,
    distanceFromEma200Pct,
    isBelowEma200,
    rsiPrev,
    rsiCurr,
    volumeRatio,
    trendState,
    trendLabel,
    priceAboveEma200Passed,
    bullishEmaAlignPassed,
    rsiMomentumPassed,
    volumeSurgePassed,
    allBuyConditionsMet,
    signal,
    autoAlertReady,
    signalReason,
    cooldownActive,
    cooldownRemainingMs,
    tradePlan
  };
}

function formatTelegramLunaMsg(evaluation, isManualTest) {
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

export default async function handler(req, res) {
  const diagnostics = [];
  const endpointPath = String(req?.url || '/api/cron/luna').split('?')[0];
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
        error: 'Unauthorized cron request: invalid secret',
        checkedAt: new Date().toISOString()
      });
    }

    if (req.method === 'HEAD') {
      return res.status(200).end();
    }

    const params = getMergedRequestParams(req);
    const forceType = String(params.force || '').toUpperCase();
    const notifyMode = String(params.notify || 'telegram').toLowerCase();

    let candles;
    let ticker;
    try {
      const fetched = await fetchBitkubLuna4HData(diagnostics);
      candles = fetched.candles;
      ticker = fetched.ticker;
    } catch (fetchErr) {
      return res.status(502).json({
        success: false,
        status: 'EXTERNAL_API_ERROR',
        stage: 'BITKUB_API_FETCH',
        endpoint: endpointPath,
        method: req.method,
        error: sanitizeErrorMessage(fetchErr, 'ดึงข้อมูลจาก Bitkub API ไม่สำเร็จ'),
        providers: diagnostics,
        checkedAt: new Date().toISOString()
      });
    }

    const evaluation = evaluateLuna4HLive(candles, ticker.last, lastLunaBuyAlertAt);

    if (evaluation.ready && evaluation.isBelowEma200 && lastLunaBuyAlertAt > 0) {
      lastLunaBuyAlertAt = 0;
    }

    const { envBotToken, envChatId } = getEnvTelegramCredentials();
    const canNotifyTelegram = notifyMode !== 'none' && Boolean(envBotToken && envChatId);

    let dispatchResult = {
      skipped: true,
      reason: evaluation.cooldownActive
        ? '24h anti-spam cooldown active'
        : 'Silent mode: Major Uptrend Buy conditions not met'
    };

    const shouldSend = evaluation.ready && (evaluation.autoAlertReady || forceType === 'BUY');
    if (shouldSend) {
      if (canNotifyTelegram) {
        try {
          const msg = formatTelegramLunaMsg(evaluation, forceType === 'BUY');
          const tgRes = await dispatchTelegramSend({ message: msg, parseMode: 'HTML' });
          dispatchResult = tgRes.body;
          if (tgRes.body.success && forceType !== 'BUY') {
            lastLunaBuyAlertAt = Date.now();
          }
        } catch (tgErr) {
          dispatchResult = {
            success: false,
            error: sanitizeErrorMessage(tgErr, 'ส่งข้อความ Telegram ไม่สำเร็จ')
          };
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
      endpoint: endpointPath,
      method: req.method,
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
      providers: diagnostics,
      checkedAt: new Date().toISOString()
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      status: 'CRON_LUNA_ERROR',
      endpoint: endpointPath,
      method: req?.method || 'GET',
      error: sanitizeErrorMessage(error, 'Bitkub LUNA cron scan failed'),
      providers: diagnostics,
      checkedAt: new Date().toISOString()
    });
  }
}
