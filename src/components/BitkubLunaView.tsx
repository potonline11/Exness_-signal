import React from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BellOff,
  CheckCircle2,
  Clock,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import type { LunaCandle, LunaEvaluation, LunaLogEntry, LunaTickerQuote } from '../types/luna';
import type { MeGoldSettings, TelegramEnvStatus } from '../types/trading';
import {
  formatCompactVolume,
  formatLunaCooldownRemaining,
  formatLunaPrice,
  LUNA_COOLDOWN_HOURS
} from '../utils/lunaEngine';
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
  onTestLunaAlert: () => void;
  onResetCooldown: () => void;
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
  onResetCooldown,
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
      : evaluation.isBelowEma200
      ? 'text-amber-300'
      : 'text-slate-200';

  const trendSurfaceClass =
    evaluation.trendState === 'STRONG_UPTREND'
      ? 'border-emerald-500/40 bg-emerald-500/5'
      : evaluation.isBelowEma200
      ? 'border-amber-500/35 bg-[#111827]'
      : 'border-slate-800 bg-[#111827]';

  const filterList = [
    evaluation.filters.priceAboveEma200,
    evaluation.filters.bullishEmaAlign,
    evaluation.filters.rsiMomentum,
    evaluation.filters.volumeSurge
  ];

  const { tradePlan } = evaluation;

  return (
    <div className="space-y-4 sm:space-y-5">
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

      {/* Row 1: Primary 3-Card Summary (Price 6 Decimals | Major Trend Buy-Only | RSI & Volume Ratio) */}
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

          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-400 font-mono-numbers">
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

        {/* Card 2: Strict Major Trend Status (Spot Buy-Only) */}
        <div className={`border rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-4 ${trendSurfaceClass}`}>
          <div>
            <p className="text-xs font-medium text-slate-400">
              สถานะเทรนด์ใหญ่ 4H (Spot Buy-Only · Silent Mode)
            </p>
            <div className={`mt-1.5 sm:mt-2 text-lg sm:text-xl font-bold leading-snug ${trendColorClass}`}>
              {evaluation.trendState === 'STRONG_UPTREND'
                ? 'ขาขึ้นใหญ่แข็งแกร่ง (EMA20 > 50 > 200)'
                : evaluation.isBelowEma200
                ? 'รอกลับตัวเป็นขาขึ้น (No Buy Signal)'
                : 'พักตัวออกข้าง — เงียบอัตโนมัติ'}
            </div>
            <p className="mt-1 text-xs text-slate-400 font-mono-numbers">
              ห่างเส้น EMA 200:{' '}
              <span
                className={
                  distPct >= 1.5
                    ? 'text-emerald-300 font-semibold'
                    : evaluation.isBelowEma200
                    ? 'text-amber-300 font-semibold'
                    : 'text-slate-300 font-semibold'
                }
              >
                {distPct >= 0 ? '+' : ''}
                {distPct.toFixed(2)}%
              </span>{' '}
              (เกณฑ์ขาขึ้น ≥ +1.50%)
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

        {/* Card 3: RSI (14) & Volume Ratio vs SMA 20 */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-medium text-slate-400">ค่า RSI (14) · เกณฑ์ &gt; 55</p>
              <div
                className={`mt-1.5 text-2xl sm:text-3xl font-bold font-mono-numbers ${
                  evaluation.rsiMomentumPassed ? 'text-emerald-400' : 'text-white'
                }`}
              >
                {evaluation.ready ? evaluation.rsiCurr.toFixed(2) : '--'}
              </div>
              <p className="mt-0.5 text-xs text-slate-400 font-mono-numbers">
                ก่อนหน้า {evaluation.ready ? evaluation.rsiPrev.toFixed(2) : '--'}
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-400">Volume / SMA 20 · &gt; 1.2x</p>
              <div
                className={`mt-1.5 text-2xl sm:text-3xl font-bold font-mono-numbers ${
                  evaluation.volumeSurgePassed ? 'text-emerald-400' : 'text-slate-200'
                }`}
              >
                {evaluation.ready ? `${evaluation.volumeRatio.toFixed(2)}x` : '--'}
              </div>
              <p className="mt-0.5 text-xs text-slate-400 font-mono-numbers">
                Vol {formatCompactVolume(evaluation.currentVolume)}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-400 font-mono-numbers">
            <span className="text-emerald-300 font-medium">Single TP +25% · ไม่มี SL</span>
            <span>SMA 20 Vol: {formatCompactVolume(evaluation.volumeSma20)}</span>
          </div>
        </div>
      </section>

      {/* Row 2: Single Take Profit (+25%) Trade Plan Frame (No SL) */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 sm:pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-white">
              แผนถือ Spot Buy-Only LUNA/THB (เป้าเดียว TP +25% · ไม่มี SL)
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
              Entry = ราคาล่าสุด · TP = Entry × 1.25 (+25%) · Stop Loss: ไม่มี SL (ถือ Spot)
            </p>
          </div>
          <span className="text-xs text-emerald-300 font-mono-numbers font-medium">
            Single TP +25% / No SL
          </span>
        </div>

        <div className="mt-3.5 sm:mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          {/* Entry */}
          <div className="p-3.5 sm:p-4 rounded-lg bg-[#0d131f] border border-slate-800">
            <div className="text-xs font-medium text-slate-400">จุดเข้าซื้อ (Entry)</div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-amber-300 font-mono-numbers">
              {evaluation.ready ? formatLunaPrice(tradePlan.entry) : '--.------'}
              <span className="text-xs font-normal text-slate-400 ml-1.5">THB</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">อ้างอิงราคาตลาด Bitkub ปัจจุบัน</div>
          </div>

          {/* Single TP (+25%) */}
          <div className="p-3.5 sm:p-4 rounded-lg bg-[#0d131f] border border-emerald-500/40">
            <div className="flex items-center justify-between gap-1 text-xs">
              <span className="font-medium text-emerald-300">เป้าขายทำกำไรเดียว (TP)</span>
              <span className="font-mono-numbers text-emerald-400 font-semibold">+25%</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-emerald-400 font-mono-numbers">
              {evaluation.ready ? formatLunaPrice(tradePlan.tp) : '--.------'}
              <span className="text-xs font-normal text-slate-400 ml-1.5">THB</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Entry × 1.25 (+{evaluation.ready ? formatLunaPrice(tradePlan.tpDiff) : '0.000000'} THB)
            </div>
          </div>

          {/* Stop Loss: None */}
          <div className="p-3.5 sm:p-4 rounded-lg bg-[#0d131f] border border-slate-700/80">
            <div className="flex items-center justify-between gap-1 text-xs">
              <span className="font-medium text-slate-300">Stop Loss (SL)</span>
              <span className="font-mono-numbers text-slate-400 font-semibold">No SL</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-200">
              ไม่มี SL (ถือ Spot)
            </div>
            <div className="mt-1 text-xs text-slate-500">ถือรอรอบใหญ่ตามกลยุทธ์ Spot Buy-Only</div>
          </div>
        </div>
      </section>

      {/* Row 3: Strict 4-Condition Major Uptrend Buy Checklist */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-3.5">
        {filterList.map(item => {
          const statusLabel = item.passed ? 'PASS' : 'WAIT';
          const statusClass = item.passed
            ? 'text-emerald-400'
            : item.tone === 'amber'
            ? 'text-amber-300'
            : 'text-slate-400';

          const borderClass = item.passed ? 'border-emerald-500/40' : 'border-slate-800';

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

      {/* Row 4: 4H Candlestick Chart (8 cols) + Signal Verdict & Silent-Mode Cooldown Panel (4 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-8">
          <LunaTradingChart
            candles={candles}
            evaluation={evaluation}
            isLoading={isLoading}
          />
        </div>

        <div className="lg:col-span-4 flex flex-col gap-4">
          {/* Signal Verdict & Silent-Mode Cooldown Card */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">สถานะสัญญาณ LUNA/THB (4H)</h2>
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <BellOff className="w-3.5 h-3.5" />
                Silent Mode
              </span>
            </div>

            {/* Verdict Box */}
            <div
              className={`p-4 rounded-lg border ${
                evaluation.allBuyConditionsMet
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                  : evaluation.isBelowEma200
                  ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                  : 'bg-[#0d131f] border-slate-800 text-slate-300'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {evaluation.allBuyConditionsMet ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-snug">{evaluation.signalHeadline}</div>
                  <p className="mt-1 text-xs opacity-90 leading-relaxed">
                    {evaluation.signalReason}
                  </p>
                </div>
              </div>
            </div>

            {/* Shared Telegram Connection + Silent Mode + 24H Anti-Spam Cooldown */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between py-2 border-b border-slate-800/80">
                <span className="text-slate-400">การเชื่อมต่อ Telegram</span>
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
                <span className="text-slate-400">โหมดสแกนอัตโนมัติ</span>
                <span
                  className={`font-semibold ${
                    settings.autoTelegramEnabled ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {settings.autoTelegramEnabled ? 'เงียบจนกว่าผ่านครบ 4 ข้อ' : 'ปิดอยู่'}
                </span>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-800/80 gap-2">
                <div>
                  <div className="text-slate-400">Anti-Spam Cooldown ({LUNA_COOLDOWN_HOURS} ชม.)</div>
                  <div className="text-[11px] text-slate-500">รีเซ็ตอัตโนมัติเมื่อหลุด EMA 200</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-semibold font-mono-numbers ${
                      evaluation.cooldownActive ? 'text-amber-300' : 'text-emerald-400'
                    }`}
                  >
                    {evaluation.cooldownActive
                      ? formatLunaCooldownRemaining(evaluation.cooldownRemainingMs)
                      : 'พร้อมแจ้งเตือน'}
                  </span>
                  {evaluation.cooldownActive && (
                    <button
                      type="button"
                      onClick={onResetCooldown}
                      title="รีเซ็ต Cooldown 24 ชม. ของ LUNA"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 bg-[#0b0f17] hover:bg-slate-800 border border-slate-700 rounded cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      รีเซ็ต
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Manual Test Telegram Button */}
            <div className="pt-1">
              <button
                type="button"
                disabled={!evaluation.ready || isSendingTelegram}
                onClick={onTestLunaAlert}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>ทดสอบส่งแจ้งเตือน LUNA 4H (Telegram)</span>
              </button>
            </div>
          </div>

          {/* Recent LUNA Alert History */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex-1 flex flex-col">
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
                  ระบบจะเงียบและบันทึกเฉพาะเมื่อผ่านเงื่อนไขขาขึ้นครบ 4 ข้อ หรือกดทดสอบด้วยตนเอง
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                {logs.slice(0, 12).map(log => {
                  const isTest = log.type === 'TEST_BUY';
                  return (
                    <div
                      key={log.id}
                      className="p-3 rounded-lg bg-[#0d131f] border border-slate-800/90 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-emerald-400">
                          SPOT BUY{isTest ? ' (ทดสอบ)' : ''}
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
                      <div className="text-[11px] text-emerald-300 font-mono-numbers">
                        TP (+25%) {formatLunaPrice(log.tp)} THB · ไม่มี SL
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
