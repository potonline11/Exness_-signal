import { sanitizeErrorMessage } from '../cron/scan.js';

let cachedLunaPayload = null;

/**
 * Fetch live Bitkub LUNA_THB 4H candles (up to 300 bars) and live ticker.
 * @param {Array<Record<string, unknown>>} [diagnostics]
 */
export async function fetchBitkubLuna4HData(diagnostics) {
  const nowMs = Date.now();
  if (cachedLunaPayload && nowMs - cachedLunaPayload.fetchedAt < 15_000) {
    diagnostics?.push({ provider: 'Bitkub LUNA_THB Cache (15s)', ok: true, durationMs: 0 });
    return {
      candles: cachedLunaPayload.candles,
      ticker: cachedLunaPayload.ticker
    };
  }

  const nowSec = Math.floor(nowMs / 1000);
  const fromSec = nowSec - 320 * 4 * 3600;
  const historyUrl = `https://api.bitkub.com/tradingview/history?symbol=LUNA_THB&resolution=240&from=${fromSec}&to=${nowSec}`;
  const tickerUrl = 'https://api.bitkub.com/api/v3/market/ticker';

  const histStart = Date.now();
  const tickerStart = Date.now();

  const [histFetch, tickerFetch] = await Promise.all([
    fetch(historyUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'MEGoldLunaScanner/1.0' },
      signal: AbortSignal.timeout(7000)
    })
      .then((res) => ({ res, err: null }))
      .catch((err) => ({ res: null, err })),
    fetch(tickerUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'MEGoldLunaScanner/1.0' },
      signal: AbortSignal.timeout(5000)
    })
      .then((res) => ({ res, err: null }))
      .catch((err) => ({ res: null, err }))
  ]);

  if (!histFetch.res) {
    const errMsg = sanitizeErrorMessage(histFetch.err, 'ไม่สามารถเชื่อมต่อ Bitkub History API ได้');
    diagnostics?.push({
      provider: 'Bitkub TradingView History (LUNA_THB 4H)',
      ok: false,
      error: errMsg,
      durationMs: Date.now() - histStart
    });
    throw new Error(`เชื่อมต่อ Bitkub API ไม่สำเร็จ: ${errMsg}`);
  }

  if (!histFetch.res.ok) {
    const errMsg = `Bitkub API ตอบกลับสถานะ HTTP ${histFetch.res.status}`;
    diagnostics?.push({
      provider: 'Bitkub TradingView History (LUNA_THB 4H)',
      ok: false,
      httpStatus: histFetch.res.status,
      error: errMsg,
      durationMs: Date.now() - histStart
    });
    throw new Error(errMsg);
  }

  const histData = await histFetch.res.json().catch(() => null);
  if (
    !histData ||
    histData.s !== 'ok' ||
    !Array.isArray(histData.t) ||
    !Array.isArray(histData.c) ||
    histData.c.length === 0
  ) {
    const errMsg = 'Bitkub API ส่งข้อมูลแท่งเทียน 4H ของ LUNA_THB ไม่สมบูรณ์หรือว่างเปล่า';
    diagnostics?.push({
      provider: 'Bitkub TradingView History (LUNA_THB 4H)',
      ok: false,
      httpStatus: histFetch.res.status,
      error: errMsg,
      durationMs: Date.now() - histStart
    });
    throw new Error(errMsg);
  }

  diagnostics?.push({
    provider: 'Bitkub TradingView History (LUNA_THB 4H)',
    ok: true,
    httpStatus: histFetch.res.status,
    durationMs: Date.now() - histStart
  });

  const len = Math.min(
    histData.t.length,
    histData.o?.length ?? 0,
    histData.h?.length ?? 0,
    histData.l?.length ?? 0,
    histData.c.length,
    histData.v?.length ?? 0
  );

  const candles = [];
  for (let i = 0; i < len; i += 1) {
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

  let ticker = {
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

  if (tickerFetch.res && tickerFetch.res.ok) {
    const tickerList = await tickerFetch.res.json().catch(() => null);
    if (Array.isArray(tickerList)) {
      const lunaRow = tickerList.find(
        (item) => String(item?.symbol || '').toUpperCase() === 'LUNA_THB'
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
          diagnostics?.push({
            provider: 'Bitkub Market Ticker (LUNA_THB)',
            ok: true,
            httpStatus: tickerFetch.res.status,
            durationMs: Date.now() - tickerStart
          });
        }
      }
    }
  } else {
    diagnostics?.push({
      provider: 'Bitkub Market Ticker (LUNA_THB)',
      ok: false,
      httpStatus: tickerFetch.res?.status,
      error: tickerFetch.err
        ? sanitizeErrorMessage(tickerFetch.err)
        : `HTTP ${tickerFetch.res?.status ?? 'ERR'}`,
      durationMs: Date.now() - tickerStart
    });
  }

  cachedLunaPayload = {
    candles: slicedCandles,
    ticker,
    fetchedAt: nowMs
  };

  return { candles: slicedCandles, ticker };
}

export default async function handler(req, res) {
  const diagnostics = [];
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({
      success: false,
      status: 'METHOD_NOT_ALLOWED',
      error: 'Method not allowed'
    });
  }

  if (req.method === 'HEAD') {
    return res.status(200).end();
  }

  try {
    const { candles, ticker } = await fetchBitkubLuna4HData(diagnostics);
    return res.status(200).json({
      success: true,
      exchange: 'Bitkub',
      symbol: 'LUNA_THB',
      timeframe: '4H',
      resolution: 240,
      barsCount: candles.length,
      ticker,
      candles,
      providers: diagnostics,
      fetchedAt: new Date().toISOString()
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      status: 'EXTERNAL_API_ERROR',
      error: sanitizeErrorMessage(error, 'ไม่สามารถดึงข้อมูล Bitkub LUNA_THB ได้'),
      providers: diagnostics,
      checkedAt: new Date().toISOString()
    });
  }
}
