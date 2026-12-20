import {
  alignUsdThbToCandles,
  fetchUsdThbMacroHistories,
  fetchUsdThbRate,
  fetchXauUsdMacroData,
  sanitizeErrorMessage
} from '../cron/scan.js';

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
    const [market, usdThb, fxHistories] = await Promise.all([
      fetchXauUsdMacroData(diagnostics),
      fetchUsdThbRate(diagnostics),
      fetchUsdThbMacroHistories(diagnostics)
    ]);

    const candles4H = alignUsdThbToCandles(market.candles4H, fxHistories.fx4H, usdThb.rate);
    const candles1D = alignUsdThbToCandles(market.candles1D, fxHistories.fxDaily, usdThb.rate);

    return res.status(200).json({
      success: true,
      purity: '99.99%',
      mode: 'MACRO_TREND_4H_1D',
      bars4HCount: candles4H.length,
      bars1DCount: candles1D.length,
      quote: market.quote,
      usdThb,
      candles4H,
      candles1D,
      providers: diagnostics,
      fetchedAt: new Date().toISOString()
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      status: 'EXTERNAL_API_ERROR',
      error: sanitizeErrorMessage(error, 'ดึงข้อมูลราคาตลาดไม่สำเร็จ'),
      providers: diagnostics,
      checkedAt: new Date().toISOString()
    });
  }
}
