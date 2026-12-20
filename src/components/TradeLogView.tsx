import React, { useMemo, useState } from 'react';
import { Download, Trash2, CheckCircle2, XCircle, ClipboardList } from 'lucide-react';
import type { TradeLogEntry } from '../types/trading';
import { formatThaiCurrency } from '../utils/meGoldEngine';

interface TradeLogViewProps {
  logs: TradeLogEntry[];
  onClearLogs: () => void;
}

type LogFilter = 'ALL' | 'STRONG_MACRO_BUY' | 'MACRO_SELL' | 'MORNING_REPORT';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const TradeLogView: React.FC<TradeLogViewProps> = ({ logs, onClearLogs }) => {
  const [filter, setFilter] = useState<LogFilter>('ALL');
  const [confirmClear, setConfirmClear] = useState(false);

  const counts = useMemo(() => {
    return {
      ALL: logs.length,
      STRONG_MACRO_BUY: logs.filter(l => l.type === 'STRONG_MACRO_BUY').length,
      MACRO_SELL: logs.filter(l => l.type === 'MACRO_SELL').length,
      MORNING_REPORT: logs.filter(l => l.type === 'MORNING_REPORT').length
    };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    if (filter === 'ALL') return logs;
    return logs.filter(item => item.type === filter);
  }, [logs, filter]);

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) return;
    const headers = [
      'เวลาไทย (Asia/Bangkok)',
      'ประเภท',
      'ราคาทอง 99.99% (บาท)',
      'XAUUSD ($)',
      'USD/THB',
      'ตัวคูณ 99.99%',
      '1D EMA 200 (บาท)',
      '1D RSI (ก่อน -> ล่าสุด)',
      '4H RSI (ก่อน -> ล่าสุด)',
      'TP1 +10% (บาท)',
      'TP2 +20% (บาท)',
      'สถานะ Telegram',
      'หมายเหตุ'
    ];
    const rows = filteredLogs.map(entry => [
      entry.thailandTime,
      entry.type,
      (entry.thaiGoldPrice ?? 0).toFixed(2),
      (entry.xauUsdPrice ?? 0).toFixed(2),
      (entry.usdThbRate ?? 0).toFixed(4),
      entry.multiplier ?? 0.4901,
      (entry.ema200_1D ?? 0).toFixed(2),
      `${(entry.rsiPrev1D ?? 0).toFixed(1)} -> ${(entry.rsiCurr1D ?? 0).toFixed(1)}`,
      `${(entry.rsiPrev4H ?? 0).toFixed(1)} -> ${(entry.rsiCurr4H ?? 0).toFixed(1)}`,
      (entry.tp1Baht ?? 0).toFixed(2),
      (entry.tp2Baht ?? 0).toFixed(2),
      entry.telegramSent ? 'ส่งสำเร็จ' : entry.telegramStatus,
      entry.note
    ]);

    const csv =
      '\uFEFF' +
      [headers, ...rows]
        .map(row => row.map(escapeCsvCell).join(','))
        .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `megold-macro-trade-log-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: LogFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'ทั้งหมด', count: counts.ALL },
    { id: 'STRONG_MACRO_BUY', label: 'STRONG MACRO BUY', count: counts.STRONG_MACRO_BUY },
    { id: 'MACRO_SELL', label: 'MACRO SELL (1D)', count: counts.MACRO_SELL },
    { id: 'MORNING_REPORT', label: 'สรุปรอบเช้า', count: counts.MORNING_REPORT }
  ];

  const getTypeBadge = (type: TradeLogEntry['type']) => {
    switch (type) {
      case 'STRONG_MACRO_BUY':
        return (
          <span className="inline-flex px-2 py-0.5 text-xs font-mono-numbers font-bold rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/40 whitespace-nowrap">
            MACRO BUY
          </span>
        );
      case 'MACRO_SELL':
        return (
          <span className="inline-flex px-2 py-0.5 text-xs font-mono-numbers font-bold rounded bg-rose-500/15 text-rose-400 border border-rose-500/40 whitespace-nowrap">
            MACRO SELL
          </span>
        );
      case 'MORNING_REPORT':
        return (
          <span className="inline-flex px-2 py-0.5 text-xs font-semibold rounded bg-amber-500/15 text-amber-300 border border-amber-500/40 whitespace-nowrap">
            สรุปรอบเช้า
          </span>
        );
      default:
        return (
          <span className="inline-flex px-2 py-0.5 text-xs font-semibold rounded bg-slate-700/60 text-slate-300 border border-slate-600 whitespace-nowrap">
            TEST
          </span>
        );
    }
  };

  return (
    <section className="space-y-4">
      <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-white">บันทึกประวัติสัญญาณเทรนด์มหภาค (Trade Log)</h1>
          <p className="text-xs text-slate-400 mt-1">
            เก็บประวัติสัญญาณ STRONG MACRO BUY (+10% / +20%), สัญญาณ MACRO SELL (1D Overbought RSI ≥ 78) และสรุปรอบเช้า
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-200 bg-[#0b0f17] hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ส่งออก CSV</span>
          </button>

          {logs.length > 0 &&
            (confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearLogs();
                    setConfirmClear(false);
                  }}
                  className="px-3 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg transition-colors cursor-pointer"
                >
                  ยืนยันลบทั้งหมด
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  ยกเลิก
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 rounded-lg transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ล้างประวัติ</span>
              </button>
            ))}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map(tab => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                active
                  ? 'bg-amber-400 text-slate-950 border-amber-400'
                  : 'bg-[#111827] text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          );
        })}
      </div>

      {/* Table */}
      <div className="bg-[#111827] border border-slate-800 rounded-xl overflow-hidden">
        {filteredLogs.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <ClipboardList className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm font-medium text-slate-300">ยังไม่มีรายการบันทึกในหมวดนี้</p>
            <p className="text-xs text-slate-500">
              เมื่อระบบตรวจพบสัญญาณ STRONG MACRO BUY หรือ MACRO SELL (1D Overbought) รายการจะถูกบันทึกไว้ที่นี่โดยอัตโนมัติ
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (zero horizontal scroll) */}
            <div className="md:hidden divide-y divide-slate-800/80">
              {filteredLogs.map(entry => (
                <div key={entry.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    {getTypeBadge(entry.type)}
                    <span className="font-mono-numbers text-[11px] text-slate-400">
                      {entry.thailandTime}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-base font-bold font-mono-numbers text-amber-300">
                      {formatThaiCurrency(entry.thaiGoldPrice ?? 0)} บาท
                    </span>
                    {entry.telegramSent ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        ส่ง Telegram แล้ว
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                        <XCircle className="w-3.5 h-3.5" />
                        ไม่สำเร็จ
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono-numbers text-slate-300">
                    <div>
                      <span className="text-slate-500">TP1/TP2: </span>
                      {entry.type === 'MACRO_SELL'
                        ? '—'
                        : `${formatThaiCurrency(entry.tp1Baht ?? 0)} / ${formatThaiCurrency(entry.tp2Baht ?? 0)}`}
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500">1D RSI: </span>
                      <span className="text-rose-300">
                        {entry.rsiPrev1D != null && entry.rsiCurr1D != null
                          ? `${entry.rsiPrev1D.toFixed(1)}→${entry.rsiCurr1D.toFixed(1)}`
                          : '—'}
                      </span>
                    </div>
                  </div>

                  {entry.note && (
                    <p className="text-[11px] text-slate-400 leading-relaxed">{entry.note}</p>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Full Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-[#0d131f] text-xs font-semibold text-slate-400">
                    <th className="py-3 px-4 whitespace-nowrap">เวลาไทย (Asia/Bangkok)</th>
                    <th className="py-3 px-4 whitespace-nowrap">ประเภท</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">ราคาทอง 99.99% (บาท)</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">TP1 (+10%)</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">TP2 (+20%)</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">1D RSI</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">4H RSI</th>
                    <th className="py-3 px-4 whitespace-nowrap">Telegram</th>
                    <th className="py-3 px-4">หมายเหตุ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {filteredLogs.map(entry => (
                    <tr key={entry.id} className="hover:bg-slate-800/35 transition-colors">
                      <td className="py-3 px-4 font-mono-numbers text-slate-300 whitespace-nowrap">
                        {entry.thailandTime}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">{getTypeBadge(entry.type)}</td>
                      <td className="py-3 px-4 text-right font-mono-numbers font-bold text-amber-300 whitespace-nowrap">
                        {formatThaiCurrency(entry.thaiGoldPrice ?? 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-numbers text-emerald-400 whitespace-nowrap">
                        {entry.type === 'MACRO_SELL' ? '—' : formatThaiCurrency(entry.tp1Baht ?? 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-numbers text-emerald-300 font-semibold whitespace-nowrap">
                        {entry.type === 'MACRO_SELL' ? '—' : formatThaiCurrency(entry.tp2Baht ?? 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-numbers text-rose-300 whitespace-nowrap">
                        {entry.rsiPrev1D != null && entry.rsiCurr1D != null
                          ? `${entry.rsiPrev1D.toFixed(1)} → ${entry.rsiCurr1D.toFixed(1)}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-numbers text-slate-200 whitespace-nowrap">
                        {(entry.rsiPrev4H ?? 0).toFixed(1)} → {(entry.rsiCurr4H ?? 0).toFixed(1)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {entry.telegramSent ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            ส่งสำเร็จ
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 text-rose-400 font-medium"
                            title={entry.telegramStatus}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            ไม่สำเร็จ
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-400 max-w-[260px] truncate" title={entry.note}>
                        {entry.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
