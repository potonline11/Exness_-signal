import React from 'react';
import { Bell, Clock, RotateCcw, Send, Sun } from 'lucide-react';
import type { MeGoldEvaluation, MeGoldSettings, TelegramEnvStatus } from '../types/trading';
import { formatCooldownRemaining, formatThaiCurrency } from '../utils/meGoldEngine';

interface SignalAutomationPanelProps {
  evaluation: MeGoldEvaluation;
  settings: MeGoldSettings;
  telegramEnvStatus: TelegramEnvStatus;
  morningReportSentToday: boolean;
  isSendingTelegram: boolean;
  onUpdateSettings: (partial: Partial<MeGoldSettings>) => void;
  onSendMorningReport: () => void;
  onSendManualMacroBuy: () => void;
  onSendManualMacroSell: () => void;
  onResetCooldown: () => void;
  onResetSellCooldown: () => void;
  onOpenTelegramModal: () => void;
}

export const SignalAutomationPanel: React.FC<SignalAutomationPanelProps> = ({
  evaluation,
  settings,
  telegramEnvStatus,
  morningReportSentToday,
  isSendingTelegram,
  onUpdateSettings,
  onSendMorningReport,
  onSendManualMacroBuy,
  onSendManualMacroSell,
  onResetCooldown,
  onResetSellCooldown,
  onOpenTelegramModal
}) => {
  const hasTelegramConfig =
    Boolean(settings.telegramBotToken.trim() && settings.telegramChatId.trim()) ||
    telegramEnvStatus.configuredViaEnv;

  const signalBannerStyle = evaluation.isWeekendClosed
    ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
    : evaluation.signal === 'MACRO_SELL'
    ? 'bg-rose-500/15 border-rose-500/45 text-rose-300'
    : evaluation.signal === 'STRONG_MACRO_BUY'
    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
    : 'bg-[#0d131f] border-slate-800 text-slate-200';

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-5 h-full">
      {/* Signal Verdict */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">สรุปสัญญาณ Macro Trend (4H & 1D)</h2>
          <span className="text-xs font-mono-numbers text-slate-400">
            Cooldown {settings.cooldownHours} ชม.
          </span>
        </div>

        <div className={`rounded-lg border p-4 space-y-1.5 ${signalBannerStyle}`}>
          <p className="text-xs text-slate-400">
            {evaluation.isWeekendClosed
              ? 'ตัวกรองวันหยุดตลาดโลก (Weekend Filter)'
              : 'สถานะสัญญาณเทรนด์มหภาค'}
          </p>
          <p className="text-xl font-bold tracking-tight">
            {evaluation.isWeekendClosed
              ? 'ตลาดโลกปิดทำการ — งดแจ้งเตือนอัตโนมัติ'
              : evaluation.signal === 'MACRO_SELL'
              ? 'MACRO SELL — 1D Overbought รุนแรง'
              : evaluation.signal === 'STRONG_MACRO_BUY'
              ? 'STRONG MACRO BUY — ผ่านครบ 4 ชั้น'
              : 'กำลังสแกนหาจุดซื้อ 4H และจุดขาย 1D'}
          </p>
          <p className="text-xs font-mono-numbers text-slate-300">
            {evaluation.isWeekendClosed
              ? `${evaluation.weekendReason} (กด Test Telegram ได้ตามปกติ)`
              : `ทอง 99.99% ≈ ${formatThaiCurrency(evaluation.thaiGoldPrice)} บ. · 1D RSI ${evaluation.rsiCurr1D.toFixed(1)} · 4H RSI ${evaluation.rsiCurr4H.toFixed(1)}`}
          </p>
        </div>

        {/* Automation Switches */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between py-2 border-b border-slate-800/80">
            <div>
              <p className="text-sm font-medium text-slate-200">สแกนอัตโนมัติทุก 1 นาที</p>
              <p className="text-xs text-slate-400">อัปเดตกราฟ 4H & 1D และ USD/THB ต่อเนื่อง</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoScanEnabled}
              onClick={() => onUpdateSettings({ autoScanEnabled: !settings.autoScanEnabled })}
              className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                settings.autoScanEnabled ? 'bg-amber-400' : 'bg-slate-700'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-slate-950 transition-transform absolute top-1 ${
                  settings.autoScanEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between py-2 border-b border-slate-800/80">
            <div>
              <p className="text-sm font-medium text-slate-200">แจ้งเตือน BUY / SELL รอบใหญ่เข้า Telegram</p>
              <p className="text-xs text-slate-400">
                {hasTelegramConfig ? 'เชื่อมต่อ Telegram พร้อมใช้งาน' : 'ยังไม่ได้ตั้งค่า Bot Token / Chat ID'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoTelegramEnabled}
              onClick={() =>
                onUpdateSettings({ autoTelegramEnabled: !settings.autoTelegramEnabled })
              }
              className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                settings.autoTelegramEnabled ? 'bg-emerald-500' : 'bg-slate-700'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-slate-950 transition-transform absolute top-1 ${
                  settings.autoTelegramEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between py-2 border-b border-slate-800/80">
            <div>
              <p className="text-sm font-medium text-slate-200">รายงานสรุปรอบเช้า (09:30–09:45 น.)</p>
              <p className="text-xs text-slate-400">
                {morningReportSentToday
                  ? `ส่งรอบเช้าของวันที่ ${evaluation.thailandDateKey} แล้ว`
                  : 'ส่งอัตโนมัติวันจันทร์–ศุกร์ (งดวันเสาร์–อาทิตย์)'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoMorningReportEnabled}
              onClick={() =>
                onUpdateSettings({
                  autoMorningReportEnabled: !settings.autoMorningReportEnabled
                })
              }
              className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                settings.autoMorningReportEnabled ? 'bg-amber-400' : 'bg-slate-700'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-slate-950 transition-transform absolute top-1 ${
                  settings.autoMorningReportEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Independent Buy & Sell 24H Cooldown Readouts */}
        <div className="space-y-2">
          <div className="flex items-center justify-between py-2 px-3 bg-[#0d131f] border border-slate-800 rounded-lg">
            <div className="flex items-center gap-2 text-xs">
              <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-slate-300">
                Cooldown ฝั่งซื้อ:{' '}
                <strong
                  className={`font-mono-numbers ${
                    evaluation.cooldownActive ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatCooldownRemaining(evaluation.cooldownRemainingMs)}
                </strong>
              </span>
            </div>
            {evaluation.cooldownActive && (
              <button
                type="button"
                onClick={onResetCooldown}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>รีเซ็ต</span>
              </button>
            )}
          </div>

          <div className="flex items-center justify-between py-2 px-3 bg-[#0d131f] border border-slate-800 rounded-lg">
            <div className="flex items-center gap-2 text-xs">
              <Clock className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span className="text-slate-300">
                Cooldown ฝั่งขาย:{' '}
                <strong
                  className={`font-mono-numbers ${
                    evaluation.sellCooldownActive ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {formatCooldownRemaining(evaluation.sellCooldownRemainingMs)}
                </strong>
              </span>
            </div>
            {evaluation.sellCooldownActive && (
              <button
                type="button"
                onClick={onResetSellCooldown}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>รีเซ็ต</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Quick Manual Actions */}
      <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
        {!hasTelegramConfig && (
          <button
            type="button"
            onClick={onOpenTelegramModal}
            className="w-full py-2.5 px-4 text-sm font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            <span>ตั้งค่า Telegram Bot Token & Chat ID</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onSendManualMacroBuy}
            disabled={isSendingTelegram || !evaluation.ready}
            className="py-2 px-3 text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>ทดสอบ MACRO BUY</span>
          </button>

          <button
            type="button"
            onClick={onSendManualMacroSell}
            disabled={isSendingTelegram || !evaluation.ready}
            className="py-2 px-3 text-xs font-semibold text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>ทดสอบ MACRO SELL</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onSendMorningReport}
          disabled={isSendingTelegram || !evaluation.ready}
          className="w-full py-2 px-4 text-xs font-medium text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/35 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Sun className="w-4 h-4" />
          <span>ส่งรายงานสรุปรอบเช้าเข้า Telegram ตอนนี้</span>
        </button>
      </div>
    </div>
  );
};
