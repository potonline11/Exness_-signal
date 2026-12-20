import React, { useEffect, useRef, useState } from 'react';
import type { Candle, MeGoldEvaluation, MeGoldSettings } from '../types/trading';
import { formatThaiCurrency } from '../utils/meGoldEngine';

interface TradingChartProps {
  candles4H: Candle[];
  candles1D: Candle[];
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
  isLoading: boolean;
}

type ChartTimeframe = '4H' | '1D';
type VisibleCount = 45 | 90 | 140 | 200;

export const TradingChart: React.FC<TradingChartProps> = ({
  candles4H,
  candles1D,
  evaluation,
  settings,
  isLoading
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('4H');
  const [visibleCount, setVisibleCount] = useState<VisibleCount>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 45 : 90
  );
  const [showEma50, setShowEma50] = useState<boolean>(true);
  const [showTargets, setShowTargets] = useState<boolean>(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 340, height: 320 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        const w = Math.max(260, Math.floor(entry.contentRect.width));
        const minH = w < 520 ? 290 : 360;
        const h = Math.max(minH, Math.floor(entry.contentRect.height));
        setDimensions({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const thaiCandles = timeframe === '4H' ? evaluation.thaiCandles4H : evaluation.thaiCandles1D;
  const xauCandles = timeframe === '4H' ? candles4H : candles1D;
  const activeSeries = timeframe === '4H' ? evaluation.series4H : evaluation.series1D;

  const totalLen = thaiCandles.length;
  const startIdx = Math.max(0, totalLen - visibleCount);
  const sliceCandles = thaiCandles.slice(startIdx);
  const sliceXauCandles = xauCandles.slice(startIdx);
  const sliceEma200 = activeSeries.ema200.slice(startIdx);
  const sliceEma50 = activeSeries.ema50.slice(startIdx);
  const sliceBB = activeSeries.bb.slice(startIdx);
  const sliceRsi = activeSeries.rsi.slice(startIdx);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || sliceCandles.length === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const { width, height } = dimensions;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#0d131f';
    ctx.fillRect(0, 0, width, height);

    const isCompact = width < 520;
    const padLeft = isCompact ? 8 : 14;
    const padRight = isCompact ? 66 : 88;
    const padTop = 18;
    const padBottom = 28;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    // Determine Y-axis min/max in Thai Baht across candles, EMA200, BB, and TP1 (+10%) / TP2 (+20%)
    let minP = Infinity;
    let maxP = -Infinity;
    for (let i = 0; i < sliceCandles.length; i++) {
      const c = sliceCandles[i];
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
      const e200 = sliceEma200[i];
      if (e200 !== null) {
        if (e200 < minP) minP = e200;
        if (e200 > maxP) maxP = e200;
      }
      const bb = sliceBB[i];
      if (bb.upper !== null && bb.upper > maxP) maxP = bb.upper;
      if (bb.lower !== null && bb.lower < minP) minP = bb.lower;
    }

    if (showTargets && evaluation.ready) {
      const { tp1Baht, tp2Baht } = evaluation.tradePlan;
      if (tp1Baht > 0) maxP = Math.max(maxP, tp1Baht);
      if (tp2Baht > 0) maxP = Math.max(maxP, tp2Baht);
    }

    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
      ctx.restore();
      return;
    }

    const padRange = (maxP - minP) * 0.08;
    minP -= padRange;
    maxP += padRange;

    const priceToY = (p: number) => padTop + ((maxP - p) / (maxP - minP)) * plotH;
    const stepX = plotW / Math.max(sliceCandles.length, 1);
    const idxToX = (i: number) => padLeft + i * stepX + stepX / 2;

    // Horizontal gridlines & Y-axis labels (THB)
    const gridSteps = 6;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';

    for (let g = 0; g <= gridSteps; g++) {
      const ratio = g / gridSteps;
      const y = padTop + ratio * plotH;
      const priceVal = maxP - ratio * (maxP - minP);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.fillText(formatThaiCurrency(priceVal), width - padRight + 8, y + 4);
    }

    // Bollinger Bands shaded area (20, 2)
    const firstValidBB = sliceBB.findIndex(b => b.upper !== null && b.lower !== null);
    if (firstValidBB !== -1) {
      ctx.beginPath();
      let started = false;
      for (let i = firstValidBB; i < sliceBB.length; i++) {
        const u = sliceBB[i].upper;
        if (u === null) continue;
        const x = idxToX(i);
        const y = priceToY(u);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      for (let i = sliceBB.length - 1; i >= firstValidBB; i--) {
        const l = sliceBB[i].lower;
        if (l === null) continue;
        ctx.lineTo(idxToX(i), priceToY(l));
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(167, 139, 250, 0.08)';
      ctx.fill();

      const drawBBLine = (key: 'upper' | 'lower' | 'middle', color: string, dashed: boolean) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = dashed ? 1 : 1.3;
        if (dashed) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        let lineStarted = false;
        for (let i = 0; i < sliceBB.length; i++) {
          const val = sliceBB[i][key];
          if (val === null) continue;
          const x = idxToX(i);
          const y = priceToY(val);
          if (!lineStarted) {
            ctx.moveTo(x, y);
            lineStarted = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
        ctx.restore();
      };

      drawBBLine('upper', 'rgba(167, 139, 250, 0.78)', false);
      drawBBLine('middle', 'rgba(148, 163, 184, 0.45)', true);
      drawBBLine('lower', 'rgba(167, 139, 250, 0.78)', false);
    }

    // Candlesticks (ME GOLD 99.99% THB)
    const candleW = Math.max(2, Math.min(11, stepX * 0.66));
    for (let i = 0; i < sliceCandles.length; i++) {
      const c = sliceCandles[i];
      const x = idxToX(i);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const isBull = c.close >= c.open;

      ctx.strokeStyle = isBull ? '#10b981' : '#f43f5e';
      ctx.fillStyle = isBull ? '#10b981' : '#f43f5e';
      ctx.lineWidth = 1.1;

      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.stroke();

      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH);
    }

    // EMA 50 line (sky blue)
    if (showEma50) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < sliceEma50.length; i++) {
        const val = sliceEma50[i];
        if (val === null) continue;
        const x = idxToX(i);
        const y = priceToY(val);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    // EMA 200 line (orange)
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    let ema200Started = false;
    for (let i = 0; i < sliceEma200.length; i++) {
      const val = sliceEma200[i];
      if (val === null) continue;
      const x = idxToX(i);
      const y = priceToY(val);
      if (!ema200Started) {
        ctx.moveTo(x, y);
        ema200Started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    // TP1 (+10%) & TP2 (+20%) Green Dashed Target Lines ONLY (NO Stop Loss)
    if (showTargets && evaluation.ready) {
      const { tp1Baht, tp2Baht, tp1DiffBaht, tp2DiffBaht } = evaluation.tradePlan;
      const levels = [
        {
          price: tp2Baht,
          label: `TP2 (+20%) ${formatThaiCurrency(tp2Baht)} บ. (+${Math.abs(tp2DiffBaht).toLocaleString('th-TH')})`,
          tag: 'TP2',
          lineColor: 'rgba(34, 197, 94, 0.92)',
          badgeBg: '#16a34a',
          textColor: '#ecfdf5',
          dash: [6, 4]
        },
        {
          price: tp1Baht,
          label: `TP1 (+10%) ${formatThaiCurrency(tp1Baht)} บ. (+${Math.abs(tp1DiffBaht).toLocaleString('th-TH')})`,
          tag: 'TP1',
          lineColor: 'rgba(16, 185, 129, 0.88)',
          badgeBg: '#059669',
          textColor: '#ecfdf5',
          dash: [4, 4]
        }
      ].filter(lvl => lvl.price > 0);

      const usedLabelYs: number[] = [];

      for (const lvl of levels) {
        const yRaw = priceToY(lvl.price);
        if (yRaw < padTop - 4 || yRaw > height - padBottom + 4) continue;

        ctx.save();
        ctx.strokeStyle = lvl.lineColor;
        ctx.lineWidth = 1.4;
        ctx.setLineDash(lvl.dash);
        ctx.beginPath();
        ctx.moveTo(padLeft, yRaw);
        ctx.lineTo(width - padRight, yRaw);
        ctx.stroke();
        ctx.restore();

        let labelY = yRaw - 6;
        if (labelY < padTop + 12) labelY = yRaw + 14;
        for (const prevY of usedLabelYs) {
          if (Math.abs(labelY - prevY) < 17) {
            labelY = prevY + 17;
          }
        }
        usedLabelYs.push(labelY);

        ctx.save();
        ctx.font = 'bold 10.5px "JetBrains Mono", monospace';
        const tw = ctx.measureText(lvl.label).width;
        const boxX = padLeft + 6;
        const boxY = labelY - 11;
        ctx.fillStyle = 'rgba(11, 15, 23, 0.9)';
        ctx.fillRect(boxX - 4, boxY, tw + 8, 15);
        ctx.strokeStyle = lvl.lineColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(boxX - 4, boxY, tw + 8, 15);
        ctx.fillStyle = lvl.textColor;
        ctx.textAlign = 'left';
        ctx.fillText(lvl.label, boxX, labelY);

        ctx.fillStyle = lvl.badgeBg;
        ctx.fillRect(width - padRight + 2, yRaw - 8, padRight - 6, 16);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.fillText(`${lvl.tag} ${formatThaiCurrency(lvl.price)}`, width - padRight + 5, yRaw + 3.5);
        ctx.restore();
      }
    }

    // Live Thai Gold 99.99% price reference line
    if (evaluation.thaiGoldPrice > 0) {
      const yLive = priceToY(evaluation.thaiGoldPrice);
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, yLive);
      ctx.lineTo(width - padRight, yLive);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(width - padRight + 2, yLive - 9, padRight - 6, 18);
      ctx.fillStyle = '#0b0f17';
      ctx.font = 'bold 10.5px "JetBrains Mono", monospace';
      ctx.fillText(formatThaiCurrency(evaluation.thaiGoldPrice), width - padRight + 6, yLive + 4);
    }

    // X-axis Thailand timestamps
    const tickDivisor = isCompact ? 3 : 6;
    const labelEvery = Math.max(1, Math.floor(sliceCandles.length / tickDivisor));
    ctx.fillStyle = '#64748b';
    ctx.font = isCompact ? '9.5px "JetBrains Mono", monospace' : '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < sliceCandles.length; i += labelEvery) {
      const thDate = new Date(sliceCandles[i].time + 7 * 3600 * 1000);
      const dd = String(thDate.getUTCDate()).padStart(2, '0');
      const mm = String(thDate.getUTCMonth() + 1).padStart(2, '0');
      const yy = String(thDate.getUTCFullYear()).slice(-2);
      const hh = String(thDate.getUTCHours()).padStart(2, '0');
      const txt = timeframe === '1D' ? `${dd}/${mm}/${yy}` : `${dd}/${mm} ${hh}:00`;
      ctx.fillText(txt, idxToX(i), height - 9);
    }

    // Hover crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < sliceCandles.length) {
      const hx = idxToX(hoverIdx);
      const hy = priceToY(sliceCandles[hoverIdx].close);
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, height - padBottom);
      ctx.moveTo(padLeft, hy);
      ctx.lineTo(width - padRight, hy);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [
    sliceCandles,
    sliceEma200,
    sliceEma50,
    sliceBB,
    showEma50,
    showTargets,
    timeframe,
    dimensions,
    hoverIdx,
    evaluation.thaiGoldPrice,
    evaluation.ready,
    evaluation.tradePlan
  ]);

  const updatePointerIdx = (clientX: number, rect: DOMRect) => {
    const x = clientX - rect.left;
    const isCompact = dimensions.width < 520;
    const padLeft = isCompact ? 8 : 14;
    const padRight = isCompact ? 66 : 88;
    const plotW = dimensions.width - padLeft - padRight;
    if (x < padLeft || x > dimensions.width - padRight || sliceCandles.length === 0) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.min(
      sliceCandles.length - 1,
      Math.max(0, Math.floor(((x - padLeft) / plotW) * sliceCandles.length))
    );
    setHoverIdx(idx);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    updatePointerIdx(e.clientX, e.currentTarget.getBoundingClientRect());
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length > 0) {
      updatePointerIdx(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
    }
  };

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < sliceCandles.length
      ? hoverIdx
      : sliceCandles.length - 1;
  const activeBar = sliceCandles[activeIdx];
  const activeXauBar = sliceXauCandles[activeIdx];
  const activeEma200 = sliceEma200[activeIdx];
  const activeEma50 = sliceEma50[activeIdx];
  const activeBB = sliceBB[activeIdx];
  const activeRsi = sliceRsi[activeIdx];

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-xl flex flex-col h-full overflow-hidden">
      {/* Header Toolbar */}
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-white whitespace-nowrap">
              กราฟทองคำแท่ง 99.99% (บาท)
            </h2>
            <div className="flex items-center bg-[#0b0f17] border border-slate-800 rounded-md p-0.5">
              <button
                type="button"
                onClick={() => {
                  setTimeframe('4H');
                  setHoverIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  timeframe === '4H'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                4H (เข้าซื้อ)
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimeframe('1D');
                  setHoverIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  timeframe === '1D'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                1D (เทรนด์ใหญ่)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono-numbers">
            <span className="text-orange-400 font-medium">
              — EMA 200 {activeEma200 ? formatThaiCurrency(activeEma200) : '--'}
            </span>
            {showEma50 && (
              <span className="text-sky-400 font-medium">
                — EMA 50 {activeEma50 ? formatThaiCurrency(activeEma50) : '--'}
              </span>
            )}
            <span className="text-violet-400 font-medium">
              BB({settings.bbPeriod},{settings.bbStdDev})
            </span>
            {showTargets && evaluation.ready && (
              <span className="text-emerald-400 font-medium">--- TP1 (+10%) / TP2 (+20%)</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTargets(v => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              showTargets
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#0b0f17] border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            TP +10%/+20%
          </button>

          <button
            type="button"
            onClick={() => setShowEma50(v => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              showEma50
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                : 'bg-[#0b0f17] border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            EMA 50
          </button>

          <div className="flex items-center bg-[#0b0f17] border border-slate-800 rounded-md p-0.5">
            {([45, 90, 140, 200] as VisibleCount[]).map(cnt => (
              <button
                key={cnt}
                type="button"
                onClick={() => setVisibleCount(cnt)}
                className={`px-2 py-1 text-xs font-mono-numbers rounded transition-colors cursor-pointer ${
                  visibleCount === cnt
                    ? 'bg-slate-800 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cnt}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live OHLC (THB) + XAU/FX Inspection Bar */}
      {activeBar && (
        <div className="px-3 sm:px-4 py-2 bg-[#0d131f] border-b border-slate-800/80 flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1 text-[11px] sm:text-xs font-mono-numbers text-slate-300">
          <span className="text-slate-400">
            [{timeframe}]{' '}
            {(() => {
              const d = new Date(activeBar.time + 7 * 3600 * 1000);
              const dd = String(d.getUTCDate()).padStart(2, '0');
              const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
              const yyyy = d.getUTCFullYear();
              const hh = String(d.getUTCHours()).padStart(2, '0');
              return timeframe === '1D' ? `${dd}/${mm}/${yyyy}` : `${dd}/${mm} ${hh}:00 น.`;
            })()}
          </span>
          <span>O {formatThaiCurrency(activeBar.open)}</span>
          <span>H {formatThaiCurrency(activeBar.high)}</span>
          <span>L {formatThaiCurrency(activeBar.low)}</span>
          <span
            className={
              activeBar.close >= activeBar.open
                ? 'text-emerald-400 font-semibold'
                : 'text-rose-400 font-semibold'
            }
          >
            C {formatThaiCurrency(activeBar.close)} บ.
          </span>
          {activeXauBar && (
            <span className="text-amber-300">
              XAU ${activeXauBar.close.toFixed(1)} · FX {(activeBar.usdThb ?? evaluation.usdThbRate).toFixed(2)}
            </span>
          )}
          {activeBB?.upper !== null && activeBB?.lower !== null && (
            <span className="text-violet-300">
              BB {formatThaiCurrency(activeBB.lower)}–{formatThaiCurrency(activeBB.upper)}
            </span>
          )}
          {activeRsi !== null && <span className="text-slate-200">RSI {activeRsi.toFixed(1)}</span>}
        </div>
      )}

      {/* Canvas Container */}
      <div ref={containerRef} className="relative flex-1 min-h-[290px] sm:min-h-[380px] w-full">
        {isLoading && sliceCandles.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400 px-4 text-center">
            กำลังโหลดข้อมูลกราฟทองคำแท่ง 99.99% ระดับ 4H และ 1D...
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            onTouchStart={handleTouchMove}
            onTouchMove={handleTouchMove}
            onTouchEnd={() => setHoverIdx(null)}
            className="block w-full h-full cursor-crosshair touch-pan-y"
          />
        )}
      </div>
    </div>
  );
};
