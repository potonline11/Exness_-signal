import React from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle
} from 'lucide-react';
import type { LunaCandle, LunaEvaluation, LunaLogEntry, LunaTickerQuote } from '../types/luna';
import type { MeGoldSettings, TelegramEnvStatus } from '../types/trading';
import { formatCompactVolume, formatLunaPrice } from '../utils/lunaEngine';
import { LunaTradingChart } from './LunaTradingChart';

interface BitkubLunaViewProps {
  candles: LunaCandle[];
  ticker: LunaTickerQuote | null;
  evaluation: LunaEvaluation;
  settings: MeGoldSettings;
  telegramEnvStatus: TelegramEnvStatus;
  logs: LunaLogEntry[];
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  secondsToNextRefresh: number;
  isSendingTelegram: boolean;
  onManualRefresh: () => void;
  onTestLunaAlert: (direction: 'BUY' | 'SELL') => void;
  onResetDuplicateLock: () => void;
  onClearLogs: () => void;
  onOpenTelegramModal: () => void;
}

export const BitkubLunaView: React.FC<BitkubLunaViewProps> = ({
  candles,
  ticker,
  evaluation,
  settings,
  telegramEnvStatus,
  logs,
  isLoading,
  isRefreshing,
  error,
  secondsToNextRefresh,
  isSendingTelegram,
  onManualRefresh,
  onTestLunaAlert,
  onResetDuplicateLock,
  onClearLogs,
  onOpenTelegramModal
}) => {
  const hasTelegram =
    Boolean(settings.telegramBotToken.trim() && settings.telegramChatId.trim()) ||
    telegramEnvStatus.configuredViaEnv;

  const isUp24h = (ticker?.percentChange ?? 0) >= 0;
  const distPct = evaluation.distanceFromEma200Pct;

  const trendColorClass =
    evaluation.trendState === 'STRONG_UPTREND'
      ? 'text-emerald-400'
      : evaluation.trendState === 'STRONG_DOWNTREND'
      ? 'text-rose-400'
      : 'text-amber-300';

  const trendSurfaceClass =
    evaluation.trendState === 'STRONG_UPTREND'
      ? 'border-emerald-500/40 bg-emerald-500/5'
      : evaluation.trendState === 'STRONG_DOWNTREND'
      ? 'border-rose-500/40 bg-rose-500/5'
      : 'border-slate-800 bg-[#111827]';

  const filterList = [
    evaluation.filters.majorTrend,
    evaluation.filters.buyTrigger,
    evaluation.filters.volumeConfirm,
    evaluation.filters.sellTrigger
  ];

  const { tradePlan } = evaluation;

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onManualRefresh}
            className="px-3 py-1 font-semibold bg-rose-500/20 hover:bg-rose-500/30 rounded-md cursor-pointer shrink-0"
          >
            ลองใหม่
          </button>
        </div>
      )}

      {/* Row 1: Primary 3-Card Summary (Price 6 Decimals | Major Trend | RSI & Volume Ratio) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
        {/* Card 1: LUNA/THB Latest Price (6 decimals) */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-400">
                ราคาล่าสุด Bitkub LUNA/THB (4H)
              </p>
              <div className="mt-1.5 sm:mt-2 flex items-baseline gap-1.5 flex-wrap">
                <span className="text-2xl sm:text-4xl font-bold tracking-tight text-white font-mono-numbers">
                  {evaluation.lastPrice > 0 ? formatLunaPrice(evaluation.lastPrice) : '--.------'}
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-400">THB</span>
              </div>
            </div>

            <button
              type="button"
              onClick={onManualRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-300 bg-[#0b0f17] hover:bg-slate-800 border border-slate-700/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>รีเฟรช</span>
            </button>
          </div>

          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono-numbers">
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex items-center gap-0.5 font-semibold ${
                  isUp24h ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isUp24h ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                24H {isUp24h ? '+' : ''}
                {(ticker?.percentChange ?? 0).toFixed(2)}%
              </span>
              <span>
                H/L {ticker ? `${formatLunaPrice(ticker.high24h)} / ${formatLunaPrice(ticker.low24h)}` : '--'}
              </span>
            </div>
            <span>
              {settings.autoScanEnabled
                ? `อัปเดตใน ${secondsToNextRefresh} วิ · ${evaluation.barsCount} แท่ง`
                : `ปิดรีเฟรชอัตโนมัติ · ${evaluation.barsCount} แท่ง`}
            </span>
          </div>
        </div>

        {/* Card 2: Strict Major Trend Status (EMA 200 ±1.5% + EMA 50) */}
        <div className={`border rounded-xl p-5 flex flex-col justify-between gap-4 ${trendSurfaceClass}`}>
          <div>
            <p className="text-xs font-medium text-slate-400">
              สถานะเทรนด์ใหญ่ 4H (Strict Major Trend Filter)
            </p>
            <div className={`mt-2 text-lg sm:text-xl font-bold leading-snug ${trendColorClass}`}>
              {evaluation.trendState === 'STRONG_UPTREND'
                ? 'ขาขึ้นใหญ่แข็งแกร่ง (เหนือ EMA 200)'
                : evaluation.trendState === 'STRONG_DOWNTREND'
                ? 'ขาลงใหญ่ (ใต้ EMA 200)'
                : 'พักตัวออกข้าง — งดเทรด'}
            </div>
            <p className="mt-1 text-xs text-slate-400 font-mono-numbers">
              ห่างเส้น EMA 200:{' '}
              <span className={distPct >= 1.5 ? 'text-emerald-300 font-semibold' : distPct <= -1.5 ? 'text-rose-300 font-semibold' : 'text-amber-300 font-semibold'}>
                {distPct >= 0 ? '+' : ''}
                {distPct.toFixed(2)}%
              </span>{' '}
              (เกณฑ์คัดกรอง ±1.50%)
            </p>
          </div>

          <div className="pt-3 border-t border-slate-800/80 grid grid-cols-3 gap-2 text-xs font-mono-numbers">
            <div>
              <div className="text-slate-500">EMA 200</div>
              <div className="text-orange-300 font-semibold mt-0.5">
                {evaluation.ready ? formatLunaPrice(evaluation.ema200) : '--'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">EMA 50</div>
              <div className="text-sky-300 font-semibold mt-0.5">
                {evaluation.ready ? formatLunaPrice(evaluation.ema50) : '--'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">EMA 20</div>
              <div className="text-violet-300 font-semibold mt-0.5">
                {evaluation.ready ? formatLunaPrice(evaluation.ema20) : '--'}
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: RSI (14), Volume Ratio vs SMA 20, and ATR (14) */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-medium text-slate-400">ค่า RSI (14) · 4H</p>
              <div
                className={`mt-1.5 text-2xl sm:text-3xl font-bold font-mono-numbers ${
                  evaluation.rsiCurr >= 75
                    ? 'text-rose-400'
                    : evaluation.rsiCurr <= 45
                    ? 'text-emerald-400'
                    : 'text-white'
                }`}
              >
                {evaluation.ready ? evaluation.rsiCurr.toFixed(2) : '--'}
              </div>
              <p className="mt-0.5 text-xs text-slate-400 font-mono-numbers">
                ก่อนหน้า {evaluation.ready ? evaluation.rsiPrev.toFixed(2) : '--'}
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-400">สัดส่วน Volume / SMA 20</p>
              <div
                className={`mt-1.5 text-2xl sm:text-3xl font-bold font-mono-numbers ${
                  evaluation.volumeRatio >= 1.5
                    ? 'text-amber-300'
                    : evaluation.volumeRatio > 1.0
                    ? 'text-emerald-400'
                    : 'text-slate-200'
                }`}
              >
                {evaluation.ready ? `${evaluation.volumeRatio.toFixed(2)}x` : '--'}
              </div>
              <p className="mt-0.5 text-xs text-slate-400 font-mono-numbers">
                Vol {formatCompactVolume(evaluation.currentVolume)}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400 font-mono-numbers">
            <span>
              ATR (14):{' '}
              <strong className="text-slate-200">
                {evaluation.ready ? `${formatLunaPrice(evaluation.atr14)} THB` : '--'}
              </strong>
            </span>
            <span>SMA 20 Vol: {formatCompactVolume(evaluation.volumeSma20)}</span>
          </div>
        </div>
      </section>

      {/* Row 2: ATR (14) Automatic Trade Plan Frame (Entry / TP1 / TP2 / SL) */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 sm:pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-white">
              แผนการเทรดอัตโนมัติ LUNA/THB (คำนวณจาก ATR 14 · 4H)
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
              Entry = ราคาล่าสุด · TP1 = +1.5×ATR (RR 1:1) · TP2 = +3.0×ATR (RR 1:2) · SL = -1.5×ATR
            </p>
          </div>
          <span className="text-xs text-slate-400 font-mono-numbers">
            1 ATR = {evaluation.ready ? formatLunaPrice(tradePlan.atr14) : '--'} THB
          </span>
        </div>

        <div className="mt-3.5 sm:mt-4 grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3.5">
          {/* Entry */}
          <div className="p-3 sm:p-4 rounded-lg bg-[#0d131f] border border-slate-800">
            <div className="text-[11px] sm:text-xs font-medium text-slate-400">จุดเข้าซื้อ (Entry)</div>
            <div className="mt-1 sm:mt-1.5 text-base sm:text-xl font-bold text-amber-300 font-mono-numbers">
              {evaluation.ready ? formatLunaPrice(tradePlan.entry) : '--.------'}
              <span className="text-[10px] sm:text-xs font-normal text-slate-400 ml-1">THB</span>
            </div>
            <div className="mt-1 text-[10px] sm:text-xs text-slate-500">ราคาตลาด Bitkub</div>
          </div>

          {/* TP1 */}
          <div className="p-3 sm:p-4 rounded-lg bg-[#0d131f] border border-emerald-500/30">
            <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs">
              <span className="font-medium text-emerald-300">เป้าขาย 1</span>
              <span className="font-mono-numbers text-emerald-400 font-semibold">
                +{tradePlan.tp1Pct.toFixed(1)}%
              </span>
            </div>
            <div className="mt-1 sm:mt-1.5 text-base sm:text-xl font-bold text-emerald-400 font-mono-numbers">
              {evaluation.ready ? formatLunaPrice(tradePlan.tp1) : '--.------'}
              <span className="text-[10px] sm:text-xs font-normal text-slate-400 ml-1">THB</span>
            </div>
            <div className="mt-1 text-[10px] sm:text-xs text-slate-500">+1.5×ATR · RR 1:1</div>
          </div>

          {/* TP2 */}
          <div className="p-3 sm:p-4 rounded-lg bg-[#0d131f] border border-emerald-500/40">
            <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs">
              <span className="font-medium text-emerald-300">เป้าขาย 2</span>
              <span className="font-mono-numbers text-emerald-400 font-semibold">
                +{tradePlan.tp2Pct.toFixed(1)}%
              </span>
            </div>
            <div className="mt-1 sm:mt-1.5 text-base sm:text-xl font-bold text-emerald-300 font-mono-numbers">
              {evaluation.ready ? formatLunaPrice(tradePlan.tp2) : '--.------'}
              <span className="text-[10px] sm:text-xs font-normal text-slate-400 ml-1">THB</span>
            </div>
            <div className="mt-1 text-[10px] sm:text-xs text-slate-500">+3.0×ATR · RR 1:2</div>
          </div>

          {/* SL */}
          <div className="p-3 sm:p-4 rounded-lg bg-[#0d131f] border border-rose-500/35">
            <div className="flex items-center justify-between gap-1 text-[11px] sm:text-xs">
              <span className="font-medium text-rose-300">ตัดขาดทุน (SL)</span>
              <span className="font-mono-numbers text-rose-400 font-semibold">
                {tradePlan.slPct.toFixed(1)}%
              </span>
            </div>
            <div className="mt-1 sm:mt-1.5 text-base sm:text-xl font-bold text-rose-400 font-mono-numbers">
              {evaluation.ready ? formatLunaPrice(tradePlan.sl) : '--.------'}
              <span className="text-[10px] sm:text-xs font-normal text-slate-400 ml-1">THB</span>
            </div>
            <div className="mt-1 text-[10px] sm:text-xs text-slate-500">-1.5×ATR (14)</div>
          </div>
        </div>
      </section>

      {/* Row 3: 4-Layer Strict Major Trend & Signal Checklist */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {filterList.map(item => {
          const isSellCard = item.key === 'sellTrigger';
          const statusLabel = isSellCard
            ? item.passed
              ? 'SELL ALERT'
              : 'NORMAL'
            : item.passed
            ? 'PASS'
            : 'WAIT';

          const statusClass = isSellCard
            ? item.passed
              ? 'text-rose-400'
              : 'text-slate-400'
            : item.passed
            ? 'text-emerald-400'
            : item.tone === 'rose'
            ? 'text-rose-400'
            : 'text-amber-300';

          const borderClass =
            isSellCard && item.passed
              ? 'border-rose-500/45'
              : !isSellCard && item.passed
              ? 'border-emerald-500/40'
              : 'border-slate-800';

          return (
            <div
              key={item.key}
              className={`bg-[#111827] border ${borderClass} rounded-xl p-4 flex flex-col justify-between gap-2`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-400 truncate">{item.title}</span>
                <span className={`text-xs font-bold font-mono-numbers shrink-0 ${statusClass}`}>
                  {statusLabel}
                </span>
              </div>
              <div className="text-sm font-semibold text-white">{item.summary}</div>
              <div className="text-xs text-slate-400 font-mono-numbers">{item.detail}</div>
            </div>
          );
        })}
      </section>

      {/* Row 4: 4H Candlestick Chart (8 cols) + Signal Verdict & Telegram Panel (4 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-8">
          <LunaTradingChart
            candles={candles}
            evaluation={evaluation}
            isLoading={isLoading}
          />
        </div>

        <div className="lg:col-span-4 flex flex-col gap-4">
          {/* Signal Verdict & Dispatch Card */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">สถานะสัญญาณ LUNA/THB (4H)</h2>
              <span className="text-xs text-slate-400">สแกน 24/7</span>
            </div>

            {/* Verdict Box */}
            <div
              className={`p-4 rounded-lg border ${
                evaluation.signal === 'BUY'
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                  : evaluation.signal === 'SELL'
                  ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
                  : 'bg-[#0d131f] border-slate-800 text-slate-300'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {evaluation.signal === 'BUY' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                ) : evaluation.signal === 'SELL' ? (
                  <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-snug">{evaluation.signalHeadline}</div>
                  <p className="mt-1 text-xs opacity-90 leading-relaxed">
                    {evaluation.signalReason}
                  </p>
                </div>
              </div>
            </div>

            {/* Shared Telegram Connection + Anti-Duplicate Guard */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between py-2 border-b border-slate-800/80">
                <span className="text-slate-400">การเชื่อมต่อ Telegram (ใช้ร่วมกับ ME GOLD)</span>
                {hasTelegram ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    พร้อมส่ง
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenTelegramModal}
                    className="font-semibold text-amber-400 hover:text-amber-300 underline cursor-pointer"
                  >
                    ยังไม่ได้ตั้งค่า
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-800/80">
                <span className="text-slate-400">แจ้งเตือนอัตโนมัติเข้า Telegram</span>
                <span
                  className={`font-semibold ${
                    settings.autoTelegramEnabled ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {settings.autoTelegramEnabled ? 'เปิดใช้งาน' : 'ปิดอยู่'}
                </span>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-800/80 gap-2">
                <span className="text-slate-400">ระบบกันส่งซ้ำ (ต่อแท่ง 4H)</span>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-semibold ${
                      evaluation.duplicateBlocked ? 'text-amber-300' : 'text-slate-300'
                    }`}
                  >
                    {evaluation.duplicateBlocked ? 'ส่งแล้วในแท่งนี้' : 'พร้อมจับสัญญาณใหม่'}
                  </span>
                  <button
                    type="button"
                    onClick={onResetDuplicateLock}
                    title="รีเซ็ตล็อกกันส่งซ้ำของ LUNA"
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-300 bg-[#0b0f17] hover:bg-slate-800 border border-slate-700 rounded cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    รีเซ็ต
                  </button>
                </div>
              </div>
            </div>

            {/* Test Telegram Alert Buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={!evaluation.ready || isSendingTelegram}
                onClick={() => onTestLunaAlert('BUY')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>ทดสอบส่งแจ้งเตือน LUNA (BUY)</span>
              </button>

              <button
                type="button"
                disabled={!evaluation.ready || isSendingTelegram}
                onClick={() => onTestLunaAlert('SELL')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>ทดสอบส่งแจ้งเตือน LUNA (SELL / TAKE PROFIT)</span>
              </button>
            </div>
          </div>

          {/* Recent LUNA Alert History */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
              <h3 className="text-xs font-semibold text-white">
                ประวัติสัญญาณ LUNA/THB ({logs.length})
              </h3>
              {logs.length > 0 && (
                <button
                  type="button"
                  onClick={onClearLogs}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>ล้าง</span>
                </button>
              )}
            </div>

            {logs.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                <p className="text-xs text-slate-400">ยังไม่มีประวัติแจ้งเตือน LUNA/THB</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  ระบบจะบันทึกอัตโนมัติเมื่อเข้าเงื่อนไข BUY / SELL หรือกดทดสอบส่งแจ้งเตือน
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                {logs.slice(0, 12).map(log => {
                  const isBuy = log.type === 'BUY' || log.type === 'TEST_BUY';
                  const isTest = log.type === 'TEST_BUY' || log.type === 'TEST_SELL';
                  return (
                    <div
                      key={log.id}
                      className="p-3 rounded-lg bg-[#0d131f] border border-slate-800/90 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-bold ${
                            isBuy ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {isBuy ? 'BUY' : 'SELL'}
                          {isTest ? ' (ทดสอบ)' : ''}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono-numbers">
                          {log.thailandTime}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-200 font-mono-numbers">
                        <span>{formatLunaPrice(log.price)} THB</span>
                        <span className="text-slate-400">
                          RSI {log.rsiCurr.toFixed(1)} · Vol {log.volumeRatio.toFixed(2)}x
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono-numbers">
                        TP1 {formatLunaPrice(log.tp1)} · TP2 {formatLunaPrice(log.tp2)} · SL{' '}
                        {formatLunaPrice(log.sl)}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {log.telegramSent ? 'ส่ง Telegram สำเร็จ' : log.telegramStatus}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
