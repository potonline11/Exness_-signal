import React from 'react';
import { Check, X, Flame } from 'lucide-react';
import type { FilterCheckResult, MeGoldEvaluation } from '../types/trading';

interface FourLayerFiltersProps {
  evaluation: MeGoldEvaluation;
}

export const FourLayerFilters: React.FC<FourLayerFiltersProps> = ({ evaluation }) => {
  const buyFilters: FilterCheckResult[] = [
    evaluation.filters.primeTime,
    evaluation.filters.macroTrend1D,
    evaluation.filters.rsiHook4H,
    evaluation.filters.pullbackCooldown4H
  ];
  const overbought = evaluation.filters.overbought1D;

  return (
    <section aria-label="สถานะตัวกรองเทรนด์มหภาคและจุดขายรอบใหญ่">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <h2 className="text-sm font-semibold text-slate-200">
          ตัวกรองเทรนด์มหภาค (1D Major Uptrend + 4H Dip Entry) และจุดขาย 1D Overbought
        </h2>
        <span className="text-xs text-slate-400 font-mono-numbers">
          {evaluation.isWeekendClosed
            ? 'ตลาดโลกปิดทำการ (Weekend Filter Active)'
            : `ฝั่งซื้อผ่าน ${buyFilters.filter(f => f.passed).length} / 4 ชั้น · 1D RSI ${evaluation.rsiCurr1D.toFixed(1)}`}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
        {buyFilters.map(filter => {
          const isPass = filter.passed;
          return (
            <div
              key={filter.key}
              className="bg-[#111827] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100 leading-snug">
                  {filter.title}
                </h3>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono-numbers font-bold rounded shrink-0 ${
                    isPass
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
                      : 'bg-rose-500/15 text-rose-400 border border-rose-500/40'
                  }`}
                >
                  {isPass ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                  {isPass ? 'PASS' : 'BLOCK'}
                </span>
              </div>

              <div className="space-y-1">
                <p
                  className={`text-sm font-semibold font-mono-numbers ${
                    isPass ? 'text-emerald-300' : 'text-slate-200'
                  }`}
                >
                  {filter.summary}
                </p>
                <p className="text-xs text-slate-400 leading-relaxed font-mono-numbers">
                  {filter.detail}
                </p>
              </div>
            </div>
          );
        })}

        {/* Card 5: 1D Overbought Filter (RSI >= 78) — Macro Sell Alert */}
        <div
          className={`bg-[#111827] rounded-xl p-4 flex flex-col justify-between gap-3 border ${
            overbought.passed
              ? 'border-rose-500/55'
              : evaluation.isOverbought1D
              ? 'border-amber-500/45'
              : 'border-slate-800'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100 leading-snug">
              {overbought.title}
            </h3>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono-numbers font-bold rounded shrink-0 ${
                overbought.passed
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/50'
                  : evaluation.isOverbought1D
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                  : 'bg-slate-800 text-slate-300 border border-slate-700'
              }`}
            >
              {overbought.passed && <Flame className="w-3 h-3" />}
              {overbought.passed
                ? 'SELL ALERT'
                : evaluation.isOverbought1D
                ? 'OVERBOUGHT'
                : 'NORMAL'}
            </span>
          </div>

          <div className="space-y-1">
            <p
              className={`text-sm font-semibold font-mono-numbers ${
                overbought.passed
                  ? 'text-rose-300'
                  : evaluation.isOverbought1D
                  ? 'text-amber-300'
                  : 'text-slate-200'
              }`}
            >
              {overbought.summary}
            </p>
            <p className="text-xs text-slate-400 leading-relaxed font-mono-numbers">
              {overbought.detail}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
