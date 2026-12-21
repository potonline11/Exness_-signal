import type {
  Dr80ActivePosition,
  Dr80MyPosition,
  Dr80SessionInfo,
  Dr80StockScanResult
} from '../types/dr80';

// Configurable single Take Profit percentage (20.0% - 30.0%) · Spot Buy-Only, No Stop Loss
export const DR80_SINGLE_TP_PCT = 25.0;

/**
 * Compute My Position Tracker metrics from user's saved THB cost basis and live DR price.
 */
export function computeDr80MyPosition(
  costBasisThb: number | undefined | null,
  currentDrPriceThb: number,
  tpPct: number = DR80_SINGLE_TP_PCT
): Dr80MyPosition | null {
  const cost = Number(costBasisThb);
  if (!Number.isFinite(cost) || cost <= 0) return null;

  const clampedTp = Number.isFinite(tpPct) ? Math.min(30, Math.max(20, tpPct)) : DR80_SINGLE_TP_PCT;
  const tpThb = Number((cost * (1 + clampedTp / 100)).toFixed(2));
  const price = Number(currentDrPriceThb);

  const pnlPct =
    Number.isFinite(price) && price > 0
      ? Number((((price - cost) / cost) * 100).toFixed(2))
      : 0;
  const distanceToTpPct =
    Number.isFinite(price) && price > 0
      ? Number(Math.max(0, ((tpThb - price) / price) * 100).toFixed(2))
      : clampedTp;
  const progressPct = Number(Math.min(100, Math.max(0, (pnlPct / clampedTp) * 100)).toFixed(1));

  return {
    costBasisThb: Number(cost.toFixed(2)),
    tpThb,
    tpPct: Number(clampedTp.toFixed(1)),
    pnlPct,
    distanceToTpPct,
    progressPct,
    tpReached: Number.isFinite(price) && price >= tpThb
  };
}

/**
 * Create a tracked Active Position from a live DR80 stock snapshot
 * using the Spot Buy-Only Single TP (+25.0%) plan with no Stop Loss.
 */
export function createDr80PositionFromStock(
  stock: Dr80StockScanResult,
  tpPct: number = DR80_SINGLE_TP_PCT
): Dr80ActivePosition {
  const clampedTp = Math.min(30, Math.max(20, tpPct));
  const mult = 1 + clampedTp / 100;
  const entryThb = Number(stock.drPriceThb.toFixed(2));
  const entryUsd = Number(stock.parentPriceUsd.toFixed(2));
  return {
    symbol: stock.symbol,
    drSymbol: stock.drSymbol,
    ticker: stock.ticker,
    entryPriceThb: entryThb,
    entryPriceUsd: entryUsd,
    tpThb: Number((entryThb * mult).toFixed(2)),
    tpUsd: Number((entryUsd * mult).toFixed(2)),
    tpPct: Number(clampedTp.toFixed(1)),
    openedAt: new Date().toISOString()
  };
}

/**
 * Format HTML Telegram alert for Top 1 Pick BUY or TP_HIT (+25.0%) ONLY. Zero Stop Loss.
 */
export function formatDr80EventTelegramMessage(params: {
  stock: Dr80StockScanResult;
  usdThbRate: number;
  session: Dr80SessionInfo;
}): string {
  const { stock, usdThbRate, session } = params;
  const { tradePlan, indicators, scoreBreakdown } = stock;
  const tpLabel = `+${tradePlan.tpPct.toFixed(1)}%`;

  const dist200 =
    scoreBreakdown?.distEma200Pct !== null && scoreBreakdown?.distEma200Pct !== undefined
      ? `${scoreBreakdown.distEma200Pct >= 0 ? '+' : ''}${scoreBreakdown.distEma200Pct.toFixed(1)}%`
      : '--';
  const dist50 =
    scoreBreakdown?.distEma50Pct !== null && scoreBreakdown?.distEma50Pct !== undefined
      ? `${scoreBreakdown.distEma50Pct >= 0 ? '+' : ''}${scoreBreakdown.distEma50Pct.toFixed(1)}%`
      : '--';

  const header =
    stock.event === 'TP_HIT'
      ? `🎯 <b>DR80 TAKE PROFIT (${tpLabel}) — ${stock.symbol} (${stock.ticker})</b>`
      : `🏆 <b>DR80 TOP 1 PICK — SPOT BUY SIGNAL (${stock.symbol} / ${stock.ticker})</b>`;

  const actionLine =
    stock.event === 'TP_HIT'
      ? `📌 <b>คำสั่ง:</b> ราคาชนเป้าหมายทำกำไร TP (${tpLabel}) — ปิดทำกำไรรอบใหญ่ทั้งหมด`
      : `📌 <b>คำสั่ง:</b> เข้าซื้อ Spot Buy-Only อันดับ #1 ที่มีโอกาสทำกำไรสูงสุดในรอบนี้`;

  return [
    header,
    `━━━━━━━━━━━━━━━━━━`,
    actionLine,
    `⭐ <b>Opportunity Score:</b> <b>${stock.opportunityScore ?? 0}%</b> (ADX ${scoreBreakdown?.trendStrengthScore ?? 0}/35 · RSI Upside ${scoreBreakdown?.upsideRoomScore ?? 0}/35 · EMA Momentum ${scoreBreakdown?.momentumScore ?? 0}/30)`,
    `🇹🇭 <b>ราคา ${stock.symbol}:</b> <b>${stock.drPriceThb.toFixed(2)} บาท</b>`,
    `🇺🇸 <b>หุ้นแม่ ${stock.ticker}:</b> <b>$${stock.parentPriceUsd.toFixed(2)}</b> (USD/THB: ${usdThbRate.toFixed(3)})`,
    ...(stock.event === 'TP_HIT'
      ? [`📈 <b>กำไรรอบนี้:</b> <b>+${stock.pnlPct.toFixed(2)}%</b>`]
      : []),
    `━━━━━━━━━━━━━━━━━━`,
    `🎯 <b>แผนถือ Spot Buy-Only (Single TP ${tpLabel}):</b>`,
    `• จุดเข้าซื้อ (Entry): <b>${tradePlan.entryThb.toFixed(2)} บ.</b> ($${tradePlan.entryUsd.toFixed(2)})`,
    `• เป้าหมายทำกำไรเดียว (TP ${tpLabel}): <b>${tradePlan.tpThb.toFixed(2)} บ.</b> ($${tradePlan.tpUsd.toFixed(2)})`,
    `━━━━━━━━━━━━━━━━━━`,
    `📊 <b>เหตุผลทางเทคนิค (Balanced Uptrend Filter):</b>`,
    `• 1D Trend: ยืนเหนือ EMA200 $${indicators.ema200_1D ?? '--'} (${dist200}) | EMA50 $${indicators.ema50_1D ?? '--'} (${dist50})`,
    `• 1D ADX (14): <b>${indicators.adx1D ?? '--'}</b> (เกณฑ์ ≥ 20) · 4H RSI (14): <b>${indicators.rsi4H ?? '--'}</b> (กรอบ 40–55 กลับตัวขึ้น)`,
    `⏱ <i>${session.thailandDateKey} ${session.thailandTimeText} น. (Asia/Bangkok)</i>`
  ].join('\n');
}

/**
 * Format HTML Telegram status summary for manual test button on the DR80 Scanner tab.
 * Appends live % P/L and remaining distance to TP (+25%) for any stock with saved cost basis.
 */
export function formatDr80TestTelegramMessage(params: {
  stocks: Dr80StockScanResult[];
  usdThbRate: number;
  session: Dr80SessionInfo;
  costBasisMap?: Record<string, number>;
}): string {
  const { stocks, usdThbRate, session, costBasisMap = {} } = params;
  const tpLabel = `+${DR80_SINGLE_TP_PCT.toFixed(1)}%`;

  const hasBuyTopPick = stocks.some(x => x.ok && x.isTopPick && x.status === 'BUY');

  const rows =
    stocks.length > 0
      ? stocks.map(s => {
          if (!s.ok) return `• <b>${s.symbol}</b>: ดึงข้อมูลไม่สำเร็จ`;
          const isBuyTopPick = s.isTopPick && s.status === 'BUY';
          const isWatchlistLeader =
            !hasBuyTopPick && (Boolean(s.isWatchlistTop) || s.opportunityRank === 1);
          const topTag = isBuyTopPick
            ? '🏆 TOP PICK · '
            : isWatchlistLeader
            ? '👀 WATCHLIST #1 · '
            : '';
          const trendTag = s.filters.majorTrend1D ? 'Uptrend' : 'Below EMA200';
          const mp =
            computeDr80MyPosition(
              costBasisMap[s.symbol] ?? s.myPosition?.costBasisThb,
              s.drPriceThb,
              s.tradePlan.tpPct
            ) ?? null;

          const displayTpThb = mp ? mp.tpThb : s.tradePlan.tpThb;
          let portfolioSuffix = '';
          if (mp) {
            const pnlSign = mp.pnlPct >= 0 ? '+' : '';
            const tpDistText = mp.tpReached
              ? `🎯 ถึงเป้า TP (+${mp.tpPct.toFixed(0)}%) แล้ว!`
              : `เหลืออีก +${mp.distanceToTpPct.toFixed(2)}% ถึง TP (+${mp.tpPct.toFixed(0)}% = ${mp.tpThb.toFixed(2)} บ.)`;
            portfolioSuffix = `\n   💼 <i>พอร์ตฉัน: ทุน ${mp.costBasisThb.toFixed(2)} บ. | กำไรปัจจุบัน <b>${pnlSign}${mp.pnlPct.toFixed(2)}%</b> | ${tpDistText}</i>`;
          }

          return `• ${topTag}<b>${s.symbol}</b> [Score <b>${s.opportunityScore ?? 0}%</b>] (${s.drPriceThb.toFixed(2)} บ. → TP ${displayTpThb.toFixed(2)} บ.) · ${trendTag} · ADX ${s.indicators.adx1D ?? '--'} · RSI4H ${s.indicators.rsi4H ?? '--'} → <b>${s.status}</b>${portfolioSuffix}`;
        })
      : ['• กำลังโหลดข้อมูลหุ้น DR80 ทั้ง 5 ตัว'];

  return [
    `🔔 <b>DR80 Scanner — Top 1 Best Pick (Spot Buy-Only · TP ${tpLabel})</b> <i>[ทดสอบ]</i>`,
    `━━━━━━━━━━━━━━━━━━`,
    `🕒 เวลาไทย: วัน${session.thailandDayName} ${session.thailandDateKey} ${session.thailandTimeText} น.`,
    `🌙 Night Session (19:00–03:00 น.): <b>${session.isNightSession ? 'เปิดสแกน' : 'นอกเวลา (โหมดเงียบ)'}</b>`,
    `💱 อัตราแลกเปลี่ยน USD/THB: <b>${usdThbRate > 0 ? usdThbRate.toFixed(3) : '--'} บาท</b>`,
    `━━━━━━━━━━━━━━━━━━`,
    ...rows,
    `━━━━━━━━━━━━━━━━━━`,
    `✅ <i>โหมดเงียบอัตโนมัติ: คัดแจ้งเตือนเฉพาะ Top 1 Pick (BUY) และ TP (${tpLabel}) เท่านั้น</i>`
  ].join('\n');
}
