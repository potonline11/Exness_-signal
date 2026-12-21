import React, { useState } from 'react';
import {
  X,
  Send,
  Eye,
  EyeOff,
  Search,
  Copy,
  Check,
  ShieldCheck,
  AlertCircle
} from 'lucide-react';
import type { MeGoldEvaluation, MeGoldSettings, TelegramEnvStatus } from '../types/trading';
import type { AppTab } from './Navbar';

interface TelegramNotifyModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: AppTab;
  settings: MeGoldSettings;
  evaluation: MeGoldEvaluation;
  telegramEnvStatus: TelegramEnvStatus;
  onUpdateSettings: (partial: Partial<MeGoldSettings>) => void;
  onTestTelegram: (botToken: string, chatId: string) => Promise<{ ok: boolean; message: string }>;
}

interface DetectedGroup {
  id: string;
  title: string;
  type: string;
}

export const TelegramNotifyModal: React.FC<TelegramNotifyModalProps> = ({
  isOpen,
  onClose,
  activeTab,
  settings,
  telegramEnvStatus,
  onUpdateSettings,
  onTestTelegram
}) => {
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [groups, setGroups] = useState<DetectedGroup[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedCron, setCopiedCron] = useState(false);

  if (!isOpen) return null;

  const isLunaTab = activeTab === 'luna';
  const isDr80Tab = activeTab === 'dr80';
  const activeChatId = isDr80Tab ? settings.telegramChatIdDr ?? '' : settings.telegramChatId;
  const activeEnvConfigured = isDr80Tab
    ? Boolean(telegramEnvStatus.configuredDrViaEnv)
    : telegramEnvStatus.configuredViaEnv;
  const activeMaskedChatId = isDr80Tab
    ? telegramEnvStatus.maskedChatIdDr || ''
    : telegramEnvStatus.maskedChatId;

  const cronUrl =
    typeof window !== 'undefined'
      ? isDr80Tab
        ? `${window.location.origin}/api/cron-dr`
        : isLunaTab
        ? `${window.location.origin}/api/cron/luna`
        : `${window.location.origin}/api/cron/scan?multiplier=${settings.multiplier}&cooldownHours=${settings.cooldownHours}`
      : isDr80Tab
      ? '/api/cron-dr'
      : isLunaTab
      ? '/api/cron/luna'
      : '/api/cron/scan';

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    const res = await onTestTelegram(settings.telegramBotToken, activeChatId);
    setFeedback({ ok: res.ok, text: res.message });
    setTesting(false);
  };

  const handleDetectGroups = async () => {
    setDetecting(true);
    setFeedback(null);
    setGroups([]);
    try {
      const res = await fetch('/api/telegram/get-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: settings.telegramBotToken })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ ok: false, text: data.error || 'ไม่สามารถค้นหากลุ่มได้' });
      } else {
        const list: DetectedGroup[] = Array.isArray(data.groups) ? data.groups : [];
        setGroups(list);
        if (list.length === 0) {
          setFeedback({
            ok: false,
            text: 'ยังไม่พบกลุ่มล่าสุด กรุณาส่งข้อความใดก็ได้ในกลุ่มที่มีบอทอยู่แล้วกดค้นหาอีกครั้ง'
          });
        } else {
          setFeedback({ ok: true, text: `พบ ${list.length} แชท/กลุ่มที่เชื่อมต่อกับบอทแล้ว` });
        }
      }
    } catch {
      setFeedback({ ok: false, text: 'เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ' });
    } finally {
      setDetecting(false);
    }
  };

  const handleCopyCron = async () => {
    try {
      await navigator.clipboard.writeText(cronUrl);
      setCopiedCron(true);
      setTimeout(() => setCopiedCron(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="telegram-modal-title"
    >
      <div className="bg-[#111827] border border-slate-800 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 id="telegram-modal-title" className="text-base font-bold text-white">
              {isDr80Tab
                ? 'ตั้งค่าการแจ้งเตือน Telegram — DR80 Scanner (Spot Buy-Only)'
                : isLunaTab
                ? 'ตั้งค่าการแจ้งเตือน Telegram — Bitkub LUNA/THB (4H Spot Buy-Only)'
                : 'ตั้งค่าการแจ้งเตือน Telegram — ME GOLD 99.99% Macro (4H & 1D)'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isDr80Tab
                ? 'คัดแจ้งเตือนเฉพาะ Top 1 Pick (BUY) ตัวเดียว และเป้าหมาย TP (+25%) ช่วง 19:00–03:00 น. (จันทร์–ศุกร์)'
                : isLunaTab
                ? 'ส่งรายงาน LUNA/THB 4H (TP เดียว +25% · ไม่มี SL · โหมดเงียบอัตโนมัติ + Cooldown 24 ชม.)'
                : 'แจ้งเตือน STRONG MACRO BUY (+10% / +20%) จันทร์–ศุกร์ · ปุ่มทดสอบใช้งานได้ตลอดเวลา'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Env Secrets Status */}
          <div className="p-3.5 rounded-lg bg-[#0d131f] border border-slate-800 flex items-start gap-3">
            <ShieldCheck
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                activeEnvConfigured ? 'text-emerald-400' : 'text-amber-400'
              }`}
            />
            <div className="text-xs space-y-1">
              <p className="font-semibold text-slate-200">
                {activeEnvConfigured
                  ? `ตรวจพบ Environment Secrets บนเซิร์ฟเวอร์แล้ว (Chat: ${activeMaskedChatId})`
                  : isDr80Tab
                  ? 'ยังไม่ได้ตั้งค่า TELEGRAM_CHAT_ID_DR บนเซิร์ฟเวอร์'
                  : 'ยังไม่ได้ตั้งค่า Environment Secrets บนเซิร์ฟเวอร์'}
              </p>
              <p className="text-slate-400 leading-relaxed">
                เพื่อความปลอดภัย ระบบจะไม่ฝัง Bot Token ไว้ในซอร์สโค้ด คุณสามารถกรอก Bot Token และ Chat ID ด้านล่างเพื่อใช้งานทันที หรือกำหนดผ่านตัวแปร{' '}
                <code className="font-mono-numbers text-slate-200">TELEGRAM_BOT_TOKEN</code> และ{' '}
                <code className="font-mono-numbers text-slate-200">
                  {isDr80Tab ? 'TELEGRAM_CHAT_ID_DR' : 'TELEGRAM_CHAT_ID'}
                </code>{' '}
                ใน Environment Secrets
              </p>
            </div>
          </div>

          {/* Bot Token Input */}
          <div className="space-y-1.5">
            <label htmlFor="tg-bot-token" className="text-xs font-semibold text-slate-300 block">
              Telegram Bot Token (จาก @BotFather)
            </label>
            <div className="relative">
              <input
                id="tg-bot-token"
                type={showToken ? 'text' : 'password'}
                autoComplete="off"
                placeholder="1234567890:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                value={settings.telegramBotToken}
                onChange={e => onUpdateSettings({ telegramBotToken: e.target.value })}
                className="w-full pl-3 pr-10 py-2.5 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-lg text-white placeholder:text-slate-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowToken(v => !v)}
                aria-label={showToken ? 'ซ่อน Token' : 'แสดง Token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Chat ID Input + Auto-detect */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="tg-chat-id" className="text-xs font-semibold text-slate-300">
                {isDr80Tab
                  ? 'Telegram Chat ID สำหรับ DR80 (เว้นว่างเพื่อใช้ TELEGRAM_CHAT_ID_DR)'
                  : 'Telegram Chat ID / Group ID'}
              </label>
              <button
                type="button"
                onClick={handleDetectGroups}
                disabled={detecting}
                className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{detecting ? 'กำลังค้นหา...' : 'ค้นหากลุ่มอัตโนมัติ'}</span>
              </button>
            </div>
            <input
              id="tg-chat-id"
              type="text"
              autoComplete="off"
              placeholder={
                isDr80Tab
                  ? 'เว้นว่างเพื่อใช้ TELEGRAM_CHAT_ID_DR หรือกรอก Chat ID เฉพาะห้อง DR80'
                  : 'เช่น -1004337812119 หรือ @channelname'
              }
              value={activeChatId}
              onChange={e =>
                onUpdateSettings(
                  isDr80Tab
                    ? { telegramChatIdDr: e.target.value }
                    : { telegramChatId: e.target.value }
                )
              }
              className="w-full px-3 py-2.5 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-lg text-white placeholder:text-slate-600 focus:outline-none"
            />

            {groups.length > 0 && (
              <div className="pt-1.5 space-y-1.5">
                <p className="text-xs text-slate-400">คลิกเพื่อเลือกกลุ่มปลายทาง:</p>
                <div className="grid grid-cols-1 gap-1.5">
                  {groups.map(g => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() =>
                        onUpdateSettings(
                          isDr80Tab ? { telegramChatIdDr: g.id } : { telegramChatId: g.id }
                        )
                      }
                      className="flex items-center justify-between px-3 py-2 text-xs bg-[#0b0f17] hover:bg-slate-800 border border-slate-700 rounded-lg text-left cursor-pointer"
                    >
                      <span className="font-medium text-slate-200 truncate">{g.title}</span>
                      <span className="font-mono-numbers text-amber-300 ml-2 shrink-0">{g.id}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                feedback.ok
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/35 text-rose-300'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-950 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                isDr80Tab
                  ? 'bg-sky-400 hover:bg-sky-300'
                  : isLunaTab
                  ? 'bg-emerald-400 hover:bg-emerald-300'
                  : 'bg-amber-400 hover:bg-amber-300'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>
                {testing
                  ? 'กำลังส่งข้อความทดสอบ...'
                  : isDr80Tab
                  ? 'ส่งรายงาน DR80 Scanner'
                  : isLunaTab
                  ? 'ส่งรายงาน LUNA/THB (4H)'
                  : 'ส่งรายงาน ME GOLD 99.99%'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              บันทึกและปิด
            </button>
          </div>

          {/* 24/7 Cron Automation Endpoint */}
          <div className="pt-4 border-t border-slate-800 space-y-2">
            <p className="text-xs font-semibold text-slate-300">
              {isDr80Tab
                ? 'Vercel Cron Endpoint (ทุก 1 ชม. 19:00–03:00 น. จันทร์–ศุกร์ · แจ้งเตือนเฉพาะ BUY / TP +25%)'
                : 'URL สำหรับตั้ง Cron Job สแกน 24 ชม. แม้ออกจากหน้าเว็บ'}
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={cronUrl}
                className="flex-1 px-3 py-2 text-xs font-mono-numbers bg-[#0b0f17] border border-slate-800 rounded-lg text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopyCron}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0b0f17] hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors shrink-0 cursor-pointer"
              >
                {copiedCron ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>คัดลอกแล้ว</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>คัดลอก</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
