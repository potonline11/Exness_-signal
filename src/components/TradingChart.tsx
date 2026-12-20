import React, { useEffect, useRef, useState } from 'react';
import type { Candle, MeGoldEvaluation, MeGoldSettings } from '../types/trading';
import { calculateMeGoldBahtPrice, formatThaiCurrency } from '../utils/meGoldEngine';

interface TradingChartProps {
  candles: Candle[];
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
  isLoading: boolean;
}

type VisibleCount = 60 | 90 | 140 | 200;

export const TradingChart: React.FC<TradingChartProps> = ({
  candles,
  evaluation,
  settings,
  isLoading
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [visibleCount, setVisibleCount] = useState<VisibleCount>(90);
  const [showEma50, setShowEma50] = useState<boolean>(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 420 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(340, Math.floor(entry.contentRect.height));
        setDimensions({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const totalLen = candles.length;
  const startIdx = Math.max(0, totalLen - visibleCount);
  const sliceCandles = candles.slice(startIdx);
  const sliceEma200 = evaluation.series.ema200.slice(startIdx);
  const sliceEma50 = evaluation.series.ema50.slice(startIdx);
  const sliceBB = evaluation.series.bb.slice(startIdx);
  const sliceRsi = evaluation.series.rsi.slice(startIdx);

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

    // Background
    ctx.fillStyle = '#0d131f';
    ctx.fillRect(0, 0, width, height);

    const padLeft = 14;
    const padRight = 72;
    const padTop = 20;
    const padBottom = 30;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    // Determine Y-axis min/max across candles, EMA200, EMA50, and BB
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

    // Horizontal gridlines & Y-axis labels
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
      ctx.fillText(priceVal.toFixed(1), width - padRight + 8, y + 4);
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

      // Upper & Lower BB lines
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

    // Candlesticks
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

    // EMA 50 line (optional subtle sky blue)
    if (showEma50) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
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

    // EMA 200 line (required bright orange #f97316)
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

    // Live spot reference line
    if (evaluation.xauUsdPrice > 0) {
      const yLive = priceToY(evaluation.xauUsdPrice);
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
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
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillText(evaluation.xauUsdPrice.toFixed(1), width - padRight + 6, yLive + 4);
    }

    // X-axis Thailand timestamps
    const labelEvery = Math.max(1, Math.floor(sliceCandles.length / 6));
    ctx.fillStyle = '#64748b';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < sliceCandles.length; i += labelEvery) {
      const thDate = new Date(sliceCandles[i].time + 7 * 3600 * 1000);
      const dd = String(thDate.getUTCDate()).padStart(2, '0');
      const mm = String(thDate.getUTCMonth() + 1).padStart(2, '0');
      const hh = String(thDate.getUTCHours()).padStart(2, '0');
      ctx.fillText(`${dd}/${mm} ${hh}:00`, idxToX(i), height - 9);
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
  }, [sliceCandles, sliceEma200, sliceEma50, sliceBB, showEma50, dimensions, hoverIdx, evaluation.xauUsdPrice]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const padLeft = 14;
    const padRight = 72;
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

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < sliceCandles.length
      ? hoverIdx
      : sliceCandles.length - 1;
  const activeBar = sliceCandles[activeIdx];
  const activeEma200 = sliceEma200[activeIdx];
  const activeEma50 = sliceEma50[activeIdx];
  const activeBB = sliceBB[activeIdx];
  const activeRsi = sliceRsi[activeIdx];

  const activeThaiGold = activeBar
    ? calculateMeGoldBahtPrice(activeBar.close, evaluation.usdThbRate, settings.multiplier)
    : 0;

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-xl flex flex-col h-full overflow-hidden">
      {/* Header Toolbar */}
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 className="text-sm font-semibold text-white whitespace-nowrap">
            กราฟแท่งเทียน XAUUSD (1H)
          </h2>
          <div className="flex items-center gap-3 text-xs font-mono-numbers">
            <span className="text-orange-400 font-medium">
              — EMA 200 {activeEma200 ? `$${activeEma200.toFixed(2)}` : '--'}
            </span>
            {showEma50 && (
              <span className="text-sky-400 font-medium">
                — EMA 50 {activeEma50 ? `$${activeEma50.toFixed(2)}` : '--'}
              </span>
            )}
            <span className="text-violet-400 font-medium">
              BB({settings.bbPeriod},{settings.bbStdDev})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
            {([60, 90, 140, 200] as VisibleCount[]).map(cnt => (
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
                {cnt}H
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live OHLC + Indicator Inspection Bar */}
      {activeBar && (
        <div className="px-4 py-2 bg-[#0d131f] border-b border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono-numbers text-slate-300">
          <span className="text-slate-400">
            {(() => {
              const d = new Date(activeBar.time + 7 * 3600 * 1000);
              return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:00 น.`;
            })()}
          </span>
          <span>O {activeBar.open.toFixed(2)}</span>
          <span>H {activeBar.high.toFixed(2)}</span>
          <span>L {activeBar.low.toFixed(2)}</span>
          <span className={activeBar.close >= activeBar.open ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
            C {activeBar.close.toFixed(2)}
          </span>
          <span className="text-amber-300">
            ≈ {formatThaiCurrency(activeThaiGold)} บ.
          </span>
          {activeBB?.upper !== null && activeBB?.lower !== null && (
            <span className="text-violet-300">
              BB {activeBB.lower.toFixed(1)}–{activeBB.upper.toFixed(1)}
            </span>
          )}
          {activeRsi !== null && (
            <span className="text-slate-200">RSI {activeRsi.toFixed(1)}</span>
          )}
        </div>
      )}

      {/* Canvas Container */}
      <div ref={containerRef} className="relative flex-1 min-h-[380px] w-full">
        {isLoading && sliceCandles.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">
            กำลังดึงข้อมูลแท่งเทียน XAUUSD 1H ย้อนหลัง 250+ แท่ง...
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            className="block w-full h-full cursor-crosshair"
          />
        )}
      </div>
    </div>
  );
};
