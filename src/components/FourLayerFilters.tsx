import React from 'react';
import { Check, X } from 'lucide-react';
import type { FilterCheckResult, MeGoldEvaluation } from '../types/trading';

interface FourLayerFiltersProps {
  evaluation: MeGoldEvaluation;
}

export const FourLayerFilters: React.FC<FourLayerFiltersProps> = ({ evaluation }) => {
  const filterList: FilterCheckResult[] = [
    evaluation.filters.primeTime,
    evaluation.filters.majorTrend,
    evaluation.filters.rsiHook,
    evaluation.filters.bbCooldown
  ];

  return (
    <section aria-label="สถานะตัวกรอง 4 ชั้น">
      <div className="flex items-center justify-between mb-2.5">
        <h2 className="text-sm font-semibold text-slate-200">
          สถานะตัวกรอง 4 ชั้น (Timeframe 1H)
        </h2>
        <span className="text-xs text-slate-400 font-mono-numbers">
          ผ่านแล้ว{' '}
          {filterList.filter(f => f.passed).length} / 4 ชั้น
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {filterList.map(filter => {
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
                  {filter.directionTag && filter.directionTag !== 'NONE' && filter.key !== 'majorTrend' && (
                    <span
                      className={`ml-2 text-xs font-bold ${
                        filter.directionTag === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      [{filter.directionTag}]
                    </span>
                  )}
                </p>
                <p className="text-xs text-slate-400 leading-relaxed font-mono-numbers">
                  {filter.detail}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
