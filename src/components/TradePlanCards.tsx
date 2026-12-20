import React from 'react';
import { Target, TrendingUp } from 'lucide-react';
import type { MeGoldEvaluation } from '../types/trading';
import { formatThaiCurrency } from '../utils/meGoldEngine';

interface TradePlanCardsProps {
  evaluation: MeGoldEvaluation;
}

export const TradePlanCards: React.FC<TradePlanCardsProps> = ({ evaluation }) => {
  const { tradePlan, ready } = evaluation;
  const tp1Gain = Math.abs(Math.round(tradePlan.tp1DiffBaht));
  const tp2Gain = Math.abs(Math.round(tradePlan.tp2DiffBaht));

  return (
    <section
      aria-label="แผนถือรอรอบใหญ่ทำกำไรทองคำแท่ง 99.99%"
      className="space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-200">
          แผนถือรอรอบใหญ่ทำกำไรใน ME GOLD 99.99% (เป้าหมาย +10% และ +20% · ไม่กำหนด Stop Loss)
        </h2>
        <span className="text-xs font-mono-numbers text-slate-400">
          Macro Hold Strategy
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {/* TP1 Card: Current Price + 10% */}
        <div className="bg-[#111827] border border-emerald-500/35 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-emerald-400">
                เป้าขายทำกำไร 1 (+10%)
              </p>
              <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                คำนวณจากราคาทองคำแท่ง 99.99% ปัจจุบัน + 10%
              </p>
            </div>
            <Target className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          </div>

          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-bold font-mono-numbers tracking-tight text-emerald-300">
                {ready && tradePlan.tp1Baht > 0
                  ? formatThaiCurrency(tradePlan.tp1Baht)
                  : '--,---'}
              </span>
              <span className="text-xs sm:text-sm font-medium text-emerald-400/90">บาท</span>
            </div>
            <span className="text-xs sm:text-sm font-mono-numbers font-semibold text-emerald-400">
              {ready ? `+${tp1Gain.toLocaleString('th-TH')} บาท (+10%)` : '-- บาท'}
            </span>
          </div>
        </div>

        {/* TP2 Card: Current Price + 20% */}
        <div className="bg-[#111827] border border-emerald-500/40 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-emerald-300">
                เป้าขายทำกำไร 2 (+20%)
              </p>
              <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                คำนวณจากราคาทองคำแท่ง 99.99% ปัจจุบัน + 20% (เป้าหมายรอบใหญ่)
              </p>
            </div>
            <TrendingUp className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
          </div>

          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-bold font-mono-numbers tracking-tight text-emerald-300">
                {ready && tradePlan.tp2Baht > 0
                  ? formatThaiCurrency(tradePlan.tp2Baht)
                  : '--,---'}
              </span>
              <span className="text-xs sm:text-sm font-medium text-emerald-400/90">บาท</span>
            </div>
            <span className="text-xs sm:text-sm font-mono-numbers font-semibold text-emerald-400">
              {ready ? `+${tp2Gain.toLocaleString('th-TH')} บาท (+20%)` : '-- บาท'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
