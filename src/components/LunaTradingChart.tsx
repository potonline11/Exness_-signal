import React, { useEffect, useRef, useState } from 'react';
import type { LunaCandle, LunaEvaluation } from '../types/luna';
import { formatCompactVolume, formatLunaPrice } from '../utils/lunaEngine';

interface LunaTradingChartProps {
  candles: LunaCandle[];
  evaluation: LunaEvaluation;
  isLoading: boolean;
}

type VisibleCount = 45 | 90 | 140 | 200;

export const LunaTradingChart: React.FC<LunaTradingChartProps> = ({
  candles,
  evaluation,
  isLoading
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [visibleCount, setVisibleCount] = useState<VisibleCount>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 45 : 90
  );
  const [showFastEmas, setShowFastEmas] = useState<boolean>(true);
  const [showPlanLines, setShowPlanLines] = useState<boolean>(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 340, height: 340 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        const w = Math.max(260, Math.floor(entry.contentRect.width));
        const minH = w < 520 ? 320 : 400;
        const h = Math.max(minH, Math.floor(entry.contentRect.height));
        setDimensions({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const totalLen = candles.length;
  const startIdx = Math.max(0, totalLen - visibleCount);
  const sliceCandles = candles.slice(startIdx);
  const sliceEma20 = evaluation.series.ema20.slice(startIdx);
  const sliceEma50 = evaluation.series.ema50.slice(startIdx);
  const sliceEma200 = evaluation.series.ema200.slice(startIdx);
  const sliceRsi = evaluation.series.rsi14.slice(startIdx);
  const sliceVolSma = evaluation.series.volSma20.slice(startIdx);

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
    const padRight = isCompact ? 72 : 92;
    const padTop = 18;
    const padBottom = 26;
    const volGap = 12;
    const totalInnerH = height - padTop - padBottom;
    const volH = Math.max(54, Math.floor(totalInnerH * 0.22));
    const priceH = totalInnerH - volH - volGap;
    const volTop = padTop + priceH + volGap;
    const plotW = width - padLeft - padRight;

    // Price range across candles, EMAs, and ATR TP/SL levels
    let minP = Infinity;
    let maxP = -Infinity;
    let maxVol = 0;

    for (let i = 0; i < sliceCandles.length; i++) {
      const c = sliceCandles[i];
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
      if (c.volume > maxVol) maxVol = c.volume;

      const vs = sliceVolSma[i];
      if (vs !== null && vs > maxVol) maxVol = vs;

      const e200 = sliceEma200[i];
      if (e200 !== null) {
        if (e200 < minP) minP = e200;
        if (e200 > maxP) maxP = e200;
      }
      if (showFastEmas) {
        const e50 = sliceEma50[i];
        const e20 = sliceEma20[i];
        if (e50 !== null) {
          if (e50 < minP) minP = e50;
          if (e50 > maxP) maxP = e50;
        }
        if (e20 !== null) {
          if (e20 < minP) minP = e20;
          if (e20 > maxP) maxP = e20;
        }
      }
    }

    if (showPlanLines && evaluation.ready) {
      const { tp1, tp2, sl } = evaluation.tradePlan;
      if (tp2 > 0) maxP = Math.max(maxP, tp2);
      if (tp1 > 0) maxP = Math.max(maxP, tp1);
      if (sl > 0) minP = Math.min(minP, sl);
    }

    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
      ctx.restore();
      return;
    }

    const padRange = (maxP - minP) * 0.08;
    minP -= padRange;
    maxP += padRange;
    if (minP < 0) minP = 0;

    const priceToY = (p: number) => padTop + ((maxP - p) / (maxP - minP)) * priceH;
    const stepX = plotW / Math.max(sliceCandles.length, 1);
    const idxToX = (i: number) => padLeft + i * stepX + stepX / 2;

    // Horizontal gridlines & Y-axis labels (6 decimals)
    const gridSteps = 5;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    ctx.font = '10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';

    for (let g = 0; g <= gridSteps; g++) {
      const ratio = g / gridSteps;
      const y = padTop + ratio * priceH;
      const priceVal = maxP - ratio * (maxP - minP);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.fillText(formatLunaPrice(priceVal), width - padRight + 6, y + 3.5);
    }

    // Divider line between price pane and volume pane
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath();
    ctx.moveTo(padLeft, volTop - volGap / 2);
    ctx.lineTo(width - padRight, volTop - volGap / 2);
    ctx.stroke();

    // Volume bars + Volume SMA 20 line
    const barW = Math.max(2, Math.min(10, stepX * 0.64));
    if (maxVol > 0) {
      for (let i = 0; i < sliceCandles.length; i++) {
        const c = sliceCandles[i];
        const x = idxToX(i);
        const h = (c.volume / maxVol) * (volH - 6);
        const isBull = c.close >= c.open;
        ctx.fillStyle = isBull ? 'rgba(16, 185, 129, 0.38)' : 'rgba(244, 63, 94, 0.38)';
        ctx.fillRect(x - barW / 2, volTop + volH - h, barW, h);
      }

      // Volume SMA 20 curve
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < sliceVolSma.length; i++) {
        const vs = sliceVolSma[i];
        if (vs === null) continue;
        const x = idxToX(i);
        const y = volTop + volH - (vs / maxVol) * (volH - 6);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`VOL ${formatCompactVolume(maxVol)}`, width - padRight + 6, volTop + 10);
      ctx.fillStyle = '#f59e0b';
      ctx.fillText('SMA 20', width - padRight + 6, volTop + 24);
    }

    // Candlesticks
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
      ctx.fillRect(x - barW / 2, bodyTop, barW, bodyH);
    }

    const drawEmaLine = (vals: Array<number | null>, color: string, lineWidth: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < vals.length; i++) {
        const v = vals[i];
        if (v === null) continue;
        const x = idxToX(i);
        const y = priceToY(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    };

    if (showFastEmas) {
      drawEmaLine(sliceEma20, '#a78bfa', 1.4); // EMA 20 violet
      drawEmaLine(sliceEma50, '#38bdf8', 1.7); // EMA 50 sky
    }
    drawEmaLine(sliceEma200, '#f97316', 2.2); // EMA 200 orange

    // ATR(14) TP1 / TP2 / SL dashed lines
    if (showPlanLines && evaluation.ready) {
      const { tp2, tp1, sl } = evaluation.tradePlan;
      const levels = [
        {
          price: tp2,
          tag: 'TP2',
          label: `TP2 ${formatLunaPrice(tp2)}`,
          lineColor: 'rgba(34, 197, 94, 0.9)',
          badgeBg: '#15803d',
          dash: [6, 4]
        },
        {
          price: tp1,
          tag: 'TP1',
          label: `TP1 ${formatLunaPrice(tp1)}`,
          lineColor: 'rgba(16, 185, 129, 0.85)',
          badgeBg: '#047857',
          dash: [4, 4]
        },
        {
          price: sl,
          tag: 'SL',
          label: `SL ${formatLunaPrice(sl)}`,
          lineColor: 'rgba(244, 63, 94, 0.88)',
          badgeBg: '#be123c',
          dash: [5, 4]
        }
      ].filter(l => l.price > 0);

      for (const lvl of levels) {
        const yRaw = priceToY(lvl.price);
        if (yRaw < padTop - 2 || yRaw > padTop + priceH + 2) continue;
        ctx.save();
        ctx.strokeStyle = lvl.lineColor;
        ctx.lineWidth = 1.25;
        ctx.setLineDash(lvl.dash);
        ctx.beginPath();
        ctx.moveTo(padLeft, yRaw);
        ctx.lineTo(width - padRight, yRaw);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.fillStyle = lvl.badgeBg;
        ctx.fillRect(width - padRight + 2, yRaw - 8, padRight - 6, 16);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(lvl.label, width - padRight + 5, yRaw + 3.5);
        ctx.restore();
      }
    }

    // Live Price horizontal reference
    if (evaluation.lastPrice > 0) {
      const yLive = priceToY(evaluation.lastPrice);
      if (yLive >= padTop && yLive <= padTop + priceH) {
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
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
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(formatLunaPrice(evaluation.lastPrice), width - padRight + 5, yLive + 3.5);
      }
    }

    // X-axis Thailand timestamps (UTC+7)
    const tickDivisor = isCompact ? 3 : 6;
    const labelEvery = Math.max(1, Math.floor(sliceCandles.length / tickDivisor));
    ctx.fillStyle = '#64748b';
    ctx.font = isCompact ? '9.5px "JetBrains Mono", monospace' : '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < sliceCandles.length; i += labelEvery) {
      const thDate = new Date(sliceCandles[i].time + 7 * 3600 * 1000);
      const dd = String(thDate.getUTCDate()).padStart(2, '0');
      const mm = String(thDate.getUTCMonth() + 1).padStart(2, '0');
      const hh = String(thDate.getUTCHours()).padStart(2, '0');
      ctx.fillText(`${dd}/${mm} ${hh}:00`, idxToX(i), height - 8);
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
    sliceEma20,
    sliceEma50,
    sliceEma200,
    sliceVolSma,
    showFastEmas,
    showPlanLines,
    dimensions,
    hoverIdx,
    evaluation.lastPrice,
    evaluation.ready,
    evaluation.tradePlan
  ]);

  const updatePointerIdx = (clientX: number, rect: DOMRect) => {
    const x = clientX - rect.left;
    const isCompact = dimensions.width < 520;
    const padLeft = isCompact ? 8 : 14;
    const padRight = isCompact ? 72 : 92;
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
  const activeEma20 = sliceEma20[activeIdx];
  const activeEma50 = sliceEma50[activeIdx];
  const activeEma200 = sliceEma200[activeIdx];
  const activeRsi = sliceRsi[activeIdx];
  const activeVolSma = sliceVolSma[activeIdx];
  const activeVolRatio =
    activeBar && activeVolSma && activeVolSma > 0 ? activeBar.volume / activeVolSma : null;

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-xl flex flex-col h-full overflow-hidden">
      {/* Chart Toolbar */}
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <h2 className="text-sm font-semibold text-white whitespace-nowrap">
            กราฟ Bitkub LUNA/THB (4H · 240m)
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono-numbers">
            <span className="text-orange-400 font-medium">
              — EMA 200 {activeEma200 ? formatLunaPrice(activeEma200) : '--'}
            </span>
            {showFastEmas && (
              <>
                <span className="text-sky-400 font-medium">
                  — EMA 50 {activeEma50 ? formatLunaPrice(activeEma50) : '--'}
                </span>
                <span className="text-violet-400 font-medium">
                  — EMA 20 {activeEma20 ? formatLunaPrice(activeEma20) : '--'}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPlanLines(v => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              showPlanLines
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#0b0f17] border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            TP1 / TP2 / SL
          </button>

          <button
            type="button"
            onClick={() => setShowFastEmas(v => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              showFastEmas
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                : 'bg-[#0b0f17] border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            EMA 20/50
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

      {/* Hover OHLCV + Indicator Bar */}
      {activeBar && (
        <div className="px-3 sm:px-4 py-2 bg-[#0d131f] border-b border-slate-800/80 flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1 text-[11px] sm:text-xs font-mono-numbers text-slate-300">
          <span className="text-slate-400">
            [4H]{' '}
            {(() => {
              const d = new Date(activeBar.time + 7 * 3600 * 1000);
              const dd = String(d.getUTCDate()).padStart(2, '0');
              const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
              const hh = String(d.getUTCHours()).padStart(2, '0');
              return `${dd}/${mm} ${hh}:00 น.`;
            })()}
          </span>
          <span>O {formatLunaPrice(activeBar.open)}</span>
          <span>H {formatLunaPrice(activeBar.high)}</span>
          <span>L {formatLunaPrice(activeBar.low)}</span>
          <span
            className={
              activeBar.close >= activeBar.open
                ? 'text-emerald-400 font-semibold'
                : 'text-rose-400 font-semibold'
            }
          >
            C {formatLunaPrice(activeBar.close)} THB
          </span>
          {activeRsi !== null && <span className="text-slate-200">RSI {activeRsi.toFixed(1)}</span>}
          <span className="text-amber-300">
            Vol {formatCompactVolume(activeBar.volume)}
            {activeVolRatio !== null ? ` (${activeVolRatio.toFixed(2)}x)` : ''}
          </span>
        </div>
      )}

      {/* Canvas Container */}
      <div ref={containerRef} className="relative flex-1 min-h-[320px] sm:min-h-[420px] w-full">
        {isLoading && sliceCandles.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400 px-4 text-center">
            กำลังโหลดข้อมูลกราฟ LUNA_THB (4H) ย้อนหลัง 250+ แท่งจาก Bitkub...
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
