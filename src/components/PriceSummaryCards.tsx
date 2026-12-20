import React, { useState, useEffect } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import type { MeGoldEvaluation, UsdThbQuote, XauSpotQuote } from '../types/trading';
import { DEFAULT_MULTIPLIER_9999, formatThaiCurrency } from '../utils/meGoldEngine';

interface PriceSummaryCardsProps {
  evaluation: MeGoldEvaluation;
  quote: XauSpotQuote | null;
  usdThb: UsdThbQuote | null;
  multiplier: number;
  onChangeMultiplier: (nextVal: number) => void;
  secondsToNextRefresh: number;
  isRefreshing: boolean;
  onManualRefresh: () => void;
}

export const PriceSummaryCards: React.FC<PriceSummaryCardsProps> = ({
  evaluation,
  quote,
  usdThb,
  multiplier,
  onChangeMultiplier,
  secondsToNextRefresh,
  isRefreshing,
  onManualRefresh
}) => {
  const [multDraft, setMultDraft] = useState<string>(String(multiplier));

  useEffect(() => {
    setMultDraft(String(multiplier));
  }, [multiplier]);

  const handleMultiplierChange = (raw: string) => {
    setMultDraft(raw);
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 2.0) {
      onChangeMultiplier(parsed);
    }
  };

  const change1h = quote?.change1h ?? 0;
  const change1hPct = quote?.change1hPct ?? 0;
  const isPositive = change1h >= 0;

  return (
    <section className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4" aria-label="ราคาตลาดแบบ Real-time">
      {/* Card 1: ME GOLD Thai Gold 99.99% Price (Primary Focal Anchor) */}
      <div className="bg-[#111827] border border-amber-500/35 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-amber-400">
              ราคาทองคำแท่ง 99.99% ME GOLD ประมาณ (บาท)
            </p>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
              มาตรฐานสากล 99.99% · XAUUSD × USD/THB × ตัวคูณ
            </p>
          </div>
          <span className="text-[11px] sm:text-xs font-mono-numbers text-slate-400 whitespace-nowrap shrink-0">
            Macro 4H & 1D
          </span>
        </div>

        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-3xl sm:text-4xl font-bold font-mono-numbers tracking-tight text-amber-300">
            {evaluation.thaiGoldPrice > 0 ? formatThaiCurrency(evaluation.thaiGoldPrice) : '--,---'}
          </span>
          <span className="text-sm font-medium text-amber-400/90">บาท</span>
          {evaluation.ready && (
            <span
              className={`text-xs font-mono-numbers font-semibold ${
                evaluation.thaiGoldChange4H >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {evaluation.thaiGoldChange4H >= 0 ? '+' : ''}
              {Math.round(evaluation.thaiGoldChange4H).toLocaleString('th-TH')} (
              {evaluation.thaiGoldChange4HPct >= 0 ? '+' : ''}
              {evaluation.thaiGoldChange4HPct.toFixed(2)}%)
            </span>
          )}
        </div>

        <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-3">
          <label
            htmlFor="megold-multiplier-input"
            className="text-xs text-slate-400 whitespace-nowrap"
          >
            ปรับตัวคูณสูตร:
          </label>
          <div className="flex items-center gap-2">
            <input
              id="megold-multiplier-input"
              type="number"
              step="0.0001"
              min="0.1"
              max="2.0"
              value={multDraft}
              onChange={e => handleMultiplierChange(e.target.value)}
              className="w-28 sm:w-24 px-2.5 py-1.5 min-h-[40px] sm:min-h-0 text-right text-base sm:text-sm font-mono-numbers font-semibold bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-md text-amber-200 focus:outline-none"
            />
            {multiplier !== DEFAULT_MULTIPLIER_9999 && (
              <button
                type="button"
                onClick={() => onChangeMultiplier(DEFAULT_MULTIPLIER_9999)}
                title={`รีเซ็ตตัวคูณ 99.99% เป็น ${DEFAULT_MULTIPLIER_9999}`}
                className="p-2 sm:p-1.5 min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center text-slate-400 hover:text-amber-300 border border-slate-700 hover:border-amber-500/50 rounded-md transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Card 2: XAUUSD Spot Price */}
      <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-300">ราคา XAUUSD ($)</p>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
              {quote?.source || 'Gold Spot / Futures (4H & 1D)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onManualRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 sm:px-2.5 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-300 hover:text-white bg-[#0b0f17] border border-slate-700 hover:border-slate-600 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>อัปเดต</span>
          </button>
        </div>

        <div className="flex items-baseline gap-2.5 flex-wrap">
          <span className="text-2xl sm:text-4xl font-bold font-mono-numbers tracking-tight text-white">
            {evaluation.xauUsdPrice > 0 ? `$${evaluation.xauUsdPrice.toFixed(2)}` : '$--,---.--'}
          </span>
          {quote && (
            <span
              className={`text-xs sm:text-sm font-mono-numbers font-semibold ${
                isPositive ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {isPositive ? '+' : ''}
              {change1h.toFixed(2)} ({isPositive ? '+' : ''}
              {change1hPct.toFixed(2)}%)
            </span>
          )}
        </div>

        <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] sm:text-xs text-slate-400">
          <span>ข้อมูล 4H: {evaluation.bars4HCount} แท่ง · 1D: {evaluation.bars1DCount} แท่ง</span>
          <span className="font-mono-numbers">
            รีเฟรชอัตโนมัติใน {secondsToNextRefresh} วิ
          </span>
        </div>
      </div>

      {/* Card 3: USD/THB Exchange Rate */}
      <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-300">ค่าเงินบาท (USD/THB)</p>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
              {usdThb?.source || 'อัตราแลกเปลี่ยน Real-time'}
            </p>
          </div>
          <span className="text-xs font-mono-numbers text-slate-400 whitespace-nowrap shrink-0">
            UTC+7
          </span>
        </div>

        <div className="flex items-baseline gap-2">
          <span className="text-2xl sm:text-4xl font-bold font-mono-numbers tracking-tight text-white">
            {evaluation.usdThbRate > 0 ? evaluation.usdThbRate.toFixed(3) : '--.---'}
          </span>
          <span className="text-xs sm:text-sm font-medium text-slate-400">บาท / USD</span>
        </div>

        <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] sm:text-xs text-slate-400">
          <span>เวลาไทย (Asia/Bangkok)</span>
          <span className="font-mono-numbers text-slate-200">
            วัน{evaluation.thailandDayName} {evaluation.thailandDateKey} · {evaluation.thailandTimeText} น.
          </span>
        </div>
      </div>
    </section>
  );
};
