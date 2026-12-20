import React, { useMemo, useState } from 'react';
import { Download, Trash2, CheckCircle2, XCircle, ClipboardList } from 'lucide-react';
import type { TradeLogEntry } from '../types/trading';
import { formatThaiCurrency } from '../utils/meGoldEngine';

interface TradeLogViewProps {
  logs: TradeLogEntry[];
  onClearLogs: () => void;
}

type LogFilter = 'ALL' | 'BUY' | 'SELL' | 'MORNING_REPORT';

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
      BUY: logs.filter(l => l.type === 'BUY').length,
      SELL: logs.filter(l => l.type === 'SELL').length,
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
      'เวลาไทย (UTC+7)',
      'ประเภท',
      'ราคาทองไทย ME GOLD (บาท)',
      'XAUUSD ($)',
      'USD/THB',
      'ตัวคูณ',
      'EMA 50',
      'EMA 200',
      'RSI ก่อนหน้า',
      'RSI ปัจจุบัน',
      'BB ล่าง',
      'BB บน',
      'สถานะ Telegram',
      'หมายเหตุ'
    ];
    const rows = filteredLogs.map(entry => [
      entry.thailandTime,
      entry.type,
      entry.thaiGoldPrice.toFixed(2),
      entry.xauUsdPrice.toFixed(2),
      entry.usdThbRate.toFixed(4),
      entry.multiplier,
      entry.ema50.toFixed(2),
      entry.ema200.toFixed(2),
      entry.rsiPrev.toFixed(2),
      entry.rsiCurr.toFixed(2),
      entry.bbLower.toFixed(2),
      entry.bbUpper.toFixed(2),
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
    a.download = `megold-trade-log-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: LogFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'ทั้งหมด', count: counts.ALL },
    { id: 'BUY', label: 'สัญญาณ BUY', count: counts.BUY },
    { id: 'SELL', label: 'สัญญาณ SELL', count: counts.SELL },
    { id: 'MORNING_REPORT', label: 'สรุปรอบเช้า', count: counts.MORNING_REPORT }
  ];

  const getTypeBadge = (type: TradeLogEntry['type']) => {
    switch (type) {
      case 'BUY':
        return (
          <span className="inline-flex px-2 py-0.5 text-xs font-mono-numbers font-bold rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/40">
            BUY
          </span>
        );
      case 'SELL':
        return (
          <span className="inline-flex px-2 py-0.5 text-xs font-mono-numbers font-bold rounded bg-rose-500/15 text-rose-400 border border-rose-500/40">
            SELL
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
          <h1 className="text-lg font-bold text-white">บันทึกประวัติสัญญาณซื้อ-ขาย (Trade Log)</h1>
          <p className="text-xs text-slate-400 mt-1">
            เก็บประวัติการแจ้งเตือน BUY/SELL และรายงานสรุปรอบเช้าพร้อมราคาทองไทย ME GOLD 96.5% และค่าอินดิเคเตอร์ 1H ณ เวลานั้น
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

          {logs.length > 0 && (
            confirmClear ? (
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
            )
          )}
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
              เมื่อระบบตรวจพบสัญญาณที่ผ่านตัวกรองครบ 4 ชั้น หรือส่งรายงานรอบเช้า รายการจะถูกบันทึกไว้ที่นี่โดยอัตโนมัติ
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-[#0d131f] text-xs font-semibold text-slate-400">
                  <th className="py-3 px-4 whitespace-nowrap">เวลาไทย (UTC+7)</th>
                  <th className="py-3 px-4 whitespace-nowrap">ประเภท</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">ราคาทองไทย (บาท)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">XAUUSD ($)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">USD/THB</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">RSI (ก่อน → ล่าสุด)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">EMA 200</th>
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
                      {formatThaiCurrency(entry.thaiGoldPrice)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-numbers text-slate-200 whitespace-nowrap">
                      ${entry.xauUsdPrice.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-numbers text-slate-300 whitespace-nowrap">
                      {entry.usdThbRate.toFixed(3)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-numbers text-slate-200 whitespace-nowrap">
                      {entry.rsiPrev.toFixed(1)} → {entry.rsiCurr.toFixed(1)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-numbers text-orange-300 whitespace-nowrap">
                      ${entry.ema200.toFixed(2)}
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
        )}
      </div>
    </section>
  );
};
