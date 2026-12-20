import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import type {
  Candle,
  MeGoldEvaluation,
  MeGoldSettings,
  TelegramEnvStatus,
  TradeLogEntry,
  UsdThbQuote,
  XauSpotQuote
} from './types/trading';
import {
  DEFAULT_MEGOLD_SETTINGS,
  evaluateMeGold1H,
  formatTelegramMorningReport,
  formatTelegramSignalMessage,
  formatTelegramTestMessage,
  playSignalChime
} from './utils/meGoldEngine';
import { Navbar, type AppTab } from './components/Navbar';
import { PriceSummaryCards } from './components/PriceSummaryCards';
import { FourLayerFilters } from './components/FourLayerFilters';
import { TradingChart } from './components/TradingChart';
import { SignalAutomationPanel } from './components/SignalAutomationPanel';
import { TradeLogView } from './components/TradeLogView';
import { ScannerSettingsView } from './components/ScannerSettingsView';
import { TelegramNotifyModal } from './components/TelegramNotifyModal';

const STORAGE_SETTINGS_KEY = 'megold_1h_settings_v1';
const STORAGE_LOGS_KEY = 'megold_1h_trade_logs_v1';
const STORAGE_LAST_ALERT_KEY = 'megold_1h_last_alert_at_v1';
const STORAGE_MORNING_DATE_KEY = 'megold_1h_last_morning_date_v1';
const REFRESH_INTERVAL_SEC = 60;

function loadStoredSettings(): MeGoldSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_MEGOLD_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<MeGoldSettings>;
    return {
      ...DEFAULT_MEGOLD_SETTINGS,
      ...parsed
    };
  } catch {
    return { ...DEFAULT_MEGOLD_SETTINGS };
  }
}

function loadStoredLogs(): TradeLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 200) : [];
  } catch {
    return [];
  }
}

function loadStoredNumber(key: string): number {
  try {
    const val = Number(localStorage.getItem(key) || '0');
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

function loadStoredString(key: string): string {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('terminal');
  const [settings, setSettings] = useState<MeGoldSettings>(loadStoredSettings);
  const [tradeLogs, setTradeLogs] = useState<TradeLogEntry[]>(loadStoredLogs);
  const [lastSignalAlertAt, setLastSignalAlertAt] = useState<number>(() =>
    loadStoredNumber(STORAGE_LAST_ALERT_KEY)
  );
  const [lastMorningReportDate, setLastMorningReportDate] = useState<string>(() =>
    loadStoredString(STORAGE_MORNING_DATE_KEY)
  );

  const [candles, setCandles] = useState<Candle[]>([]);
  const [quote, setQuote] = useState<XauSpotQuote | null>(null);
  const [usdThb, setUsdThb] = useState<UsdThbQuote | null>(null);
  const [isLoadingMarket, setIsLoadingMarket] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [marketError, setMarketError] = useState<string | null>(null);

  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [secondsToNextRefresh, setSecondsToNextRefresh] = useState<number>(REFRESH_INTERVAL_SEC);

  const [telegramModalOpen, setTelegramModalOpen] = useState<boolean>(false);
  const [isSendingTelegram, setIsSendingTelegram] = useState<boolean>(false);
  const [telegramEnvStatus, setTelegramEnvStatus] = useState<TelegramEnvStatus>({
    hasEnvBotToken: false,
    hasEnvChatId: false,
    configuredViaEnv: false,
    maskedChatId: ''
  });
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const inFlightMorningRef = useRef<string>('');
  const inFlightSignalRef = useRef<string>('');
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5000);
  }, []);

  // Persist settings (keep user's Telegram Bot Token out of localStorage? Allow saving Chat ID & scanner prefs safely;
  // bot token stays in sessionStorage/memory or persisted only if user opts in—keep standard localStorage for preferences
  // while keeping botToken in sessionStorage so it clears when browser closes for safer handling.)
  useEffect(() => {
    try {
      const { telegramBotToken, ...safePersist } = settings;
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(safePersist));
      if (telegramBotToken) {
        sessionStorage.setItem('megold_tg_session_token', telegramBotToken);
      } else {
        sessionStorage.removeItem('megold_tg_session_token');
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  // Hydrate session token once on mount
  useEffect(() => {
    try {
      const sessToken = sessionStorage.getItem('megold_tg_session_token');
      if (sessToken) {
        setSettings(prev => (prev.telegramBotToken ? prev : { ...prev, telegramBotToken: sessToken }));
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LOGS_KEY, JSON.stringify(tradeLogs.slice(0, 200)));
    } catch {
      // Ignore
    }
  }, [tradeLogs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LAST_ALERT_KEY, String(lastSignalAlertAt));
    } catch {
      // Ignore
    }
  }, [lastSignalAlertAt]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MORNING_DATE_KEY, lastMorningReportDate);
    } catch {
      // Ignore
    }
  }, [lastMorningReportDate]);

  const updateSettings = useCallback((partial: Partial<MeGoldSettings>) => {
    setSettings(prev => ({ ...prev, ...partial }));
  }, []);

  const resetDefaults = useCallback(() => {
    setSettings(prev => ({
      ...DEFAULT_MEGOLD_SETTINGS,
      telegramBotToken: prev.telegramBotToken,
      telegramChatId: prev.telegramChatId
    }));
    showToast(true, 'คืนค่าพารามิเตอร์มาตรฐาน ME GOLD 1H เรียบร้อยแล้ว');
  }, [showToast]);

  // Fetch Telegram env status on mount
  useEffect(() => {
    fetch('/api/telegram/status')
      .then(r => (r.ok ? r.json() : null))
      .then((data: TelegramEnvStatus | null) => {
        if (data) setTelegramEnvStatus(data);
      })
      .catch(() => {
        // Ignore network status check error
      });
  }, []);

  // Fetch real-time XAUUSD 1H (250+ bars) + USD/THB
  const fetchMarketData = useCallback(async (isInitial = false) => {
    if (!isInitial) setIsRefreshing(true);
    try {
      const res = await fetch('/api/market/megold', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'ไม่สามารถดึงข้อมูลราคาตลาดได้');
      }
      setCandles(Array.isArray(data.candles) ? data.candles : []);
      setQuote(data.quote || null);
      setUsdThb(data.usdThb || null);
      setMarketError(null);
      setSecondsToNextRefresh(REFRESH_INTERVAL_SEC);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ดึงข้อมูลตลาดไม่สำเร็จ';
      setMarketError(msg);
    } finally {
      setIsLoadingMarket(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchMarketData(true);
  }, [fetchMarketData]);

  // 1-second clock & 60-second auto-refresh countdown
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
      setSecondsToNextRefresh(prev => {
        if (!settings.autoScanEnabled) return prev;
        if (prev <= 1) {
          fetchMarketData(false);
          return REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [settings.autoScanEnabled, fetchMarketData]);

  // Core 4-layer ME GOLD 1H Evaluation
  const evaluation: MeGoldEvaluation = useMemo(() => {
    return evaluateMeGold1H({
      candles,
      xauUsdPrice: quote?.bid ?? 0,
      usdThbRate: usdThb?.rate ?? 0,
      settings,
      lastSignalAlertAt,
      nowMs: nowTick
    });
  }, [candles, quote, usdThb, settings, lastSignalAlertAt, nowTick]);

  const appendTradeLog = useCallback(
    (params: {
      type: TradeLogEntry['type'];
      evalSnap: MeGoldEvaluation;
      telegramSent: boolean;
      telegramStatus: string;
      note: string;
    }) => {
      const { type, evalSnap, telegramSent, telegramStatus, note } = params;
      const entry: TradeLogEntry = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        thailandTime: `${evalSnap.thailandDateKey} ${evalSnap.thailandTimeText}`,
        type,
        thaiGoldPrice: evalSnap.thaiGoldPrice,
        xauUsdPrice: evalSnap.xauUsdPrice,
        usdThbRate: evalSnap.usdThbRate,
        multiplier: settings.multiplier,
        ema50: evalSnap.ema50,
        ema200: evalSnap.ema200,
        rsiPrev: evalSnap.rsiPrev,
        rsiCurr: evalSnap.rsiCurr,
        bbUpper: evalSnap.bbUpper,
        bbLower: evalSnap.bbLower,
        telegramSent,
        telegramStatus,
        note
      };
      setTradeLogs(prev => [entry, ...prev].slice(0, 200));
    },
    [settings.multiplier]
  );

  const sendTelegramMessage = useCallback(
    async (
      message: string,
      overrideToken?: string,
      overrideChatId?: string
    ): Promise<{ ok: boolean; message: string }> => {
      setIsSendingTelegram(true);
      try {
        const res = await fetch('/api/telegram/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            botToken: overrideToken !== undefined ? overrideToken : settings.telegramBotToken,
            chatId: overrideChatId !== undefined ? overrideChatId : settings.telegramChatId,
            message,
            parseMode: 'HTML'
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          return { ok: false, message: data.error || 'ส่งข้อความ Telegram ไม่สำเร็จ' };
        }
        return { ok: true, message: data.message || 'ส่งข้อความเข้ากลุ่ม Telegram เรียบร้อยแล้ว' };
      } catch {
        return { ok: false, message: 'เชื่อมต่อเซิร์ฟเวอร์ Telegram ไม่สำเร็จ' };
      } finally {
        setIsSendingTelegram(false);
      }
    },
    [settings.telegramBotToken, settings.telegramChatId]
  );

  const hasTelegramConfigured =
    Boolean(settings.telegramBotToken.trim() && settings.telegramChatId.trim()) ||
    telegramEnvStatus.configuredViaEnv;

  // Automatic Morning Summary Report (09:30 - 09:45 UTC+7, once per day)
  useEffect(() => {
    if (!settings.autoMorningReportEnabled || !evaluation.ready) return;
    if (!evaluation.isMorningReportWindow) return;
    if (lastMorningReportDate === evaluation.thailandDateKey) return;
    if (inFlightMorningRef.current === evaluation.thailandDateKey) return;
    if (!hasTelegramConfigured) return;

    inFlightMorningRef.current = evaluation.thailandDateKey;
    const msg = formatTelegramMorningReport({ evaluation, settings });

    sendTelegramMessage(msg).then(res => {
      appendTradeLog({
        type: 'MORNING_REPORT',
        evalSnap: evaluation,
        telegramSent: res.ok,
        telegramStatus: res.message,
        note: 'รายงานสรุปสถานะรอบเช้าอัตโนมัติ (09:30–09:45 น.)'
      });
      if (res.ok) {
        setLastMorningReportDate(evaluation.thailandDateKey);
        if (settings.soundEnabled) playSignalChime('INFO');
        showToast(true, 'ส่งรายงานสรุปรอบเช้าเข้า Telegram อัตโนมัติแล้ว');
      } else {
        inFlightMorningRef.current = '';
      }
    });
  }, [
    settings,
    evaluation,
    lastMorningReportDate,
    hasTelegramConfigured,
    sendTelegramMessage,
    appendTradeLog,
    showToast
  ]);

  // Automatic 4-Layer BUY/SELL Signal Alert + 4H Cooldown + Trade Log
  useEffect(() => {
    if (!evaluation.ready || !evaluation.allPassed || evaluation.signal === 'NONE') return;
    if (evaluation.cooldownActive) return;

    const signalKey = `${evaluation.signal}_${evaluation.evaluatedBarTime}`;
    if (inFlightSignalRef.current === signalKey) return;
    inFlightSignalRef.current = signalKey;

    const direction = evaluation.signal;
    const now = Date.now();
    setLastSignalAlertAt(now);
    if (settings.soundEnabled) playSignalChime(direction);

    if (settings.autoTelegramEnabled && hasTelegramConfigured) {
      const msg = formatTelegramSignalMessage({
        direction,
        evaluation,
        settings
      });
      sendTelegramMessage(msg).then(res => {
        appendTradeLog({
          type: direction,
          evalSnap: evaluation,
          telegramSent: res.ok,
          telegramStatus: res.message,
          note: `สัญญาณอัตโนมัติ 1H ผ่านครบ 4 ชั้น (เริ่ม Cooldown ${settings.cooldownHours} ชม.)`
        });
        showToast(
          res.ok,
          res.ok
            ? `ส่งสัญญาณ ${direction} เข้า Telegram และเริ่ม Cooldown ${settings.cooldownHours} ชม. แล้ว`
            : `พบสัญญาณ ${direction} แต่ส่ง Telegram ไม่สำเร็จ: ${res.message}`
        );
      });
    } else {
      appendTradeLog({
        type: direction,
        evalSnap: evaluation,
        telegramSent: false,
        telegramStatus: 'ปิดการส่งอัตโนมัติหรือยังไม่ได้ตั้งค่า Telegram',
        note: `พบสัญญาณ ${direction} ครบ 4 ชั้นบนหน้าจอ (เริ่ม Cooldown ${settings.cooldownHours} ชม.)`
      });
      showToast(true, `ตรวจพบสัญญาณ ${direction} ผ่านตัวกรองครบ 4 ชั้นและบันทึกลง Trade Log แล้ว`);
    }
  }, [
    evaluation,
    settings,
    hasTelegramConfigured,
    sendTelegramMessage,
    appendTradeLog,
    showToast
  ]);

  const handleManualMorningReport = async () => {
    if (!evaluation.ready) return;
    const msg = formatTelegramMorningReport({ evaluation, settings });
    const res = await sendTelegramMessage(msg);
    appendTradeLog({
      type: 'MORNING_REPORT',
      evalSnap: evaluation,
      telegramSent: res.ok,
      telegramStatus: res.message,
      note: 'ส่งรายงานสรุปรอบเช้าด้วยตนเอง'
    });
    if (res.ok) setLastMorningReportDate(evaluation.thailandDateKey);
    showToast(res.ok, res.ok ? 'ส่งรายงานสรุปรอบเช้าเข้า Telegram เรียบร้อยแล้ว' : res.message);
  };

  const handleManualSignal = async (dir: 'BUY' | 'SELL') => {
    if (!evaluation.ready) return;
    const msg = formatTelegramSignalMessage({
      direction: dir,
      evaluation,
      settings,
      isManualTest: true
    });
    const res = await sendTelegramMessage(msg);
    appendTradeLog({
      type: dir,
      evalSnap: evaluation,
      telegramSent: res.ok,
      telegramStatus: res.message,
      note: `ทดสอบส่งสัญญาณ ${dir} เข้า Telegram ด้วยตนเอง`
    });
    if (res.ok && settings.soundEnabled) playSignalChime(dir);
    showToast(res.ok, res.ok ? `ทดสอบส่งสัญญาณ ${dir} เข้า Telegram สำเร็จ` : res.message);
  };

  const handleTestTelegram = async (botToken: string, chatId: string) => {
    const msg = formatTelegramTestMessage({ evaluation, settings });
    const res = await sendTelegramMessage(msg, botToken, chatId);
    appendTradeLog({
      type: 'TEST',
      evalSnap: evaluation,
      telegramSent: res.ok,
      telegramStatus: res.message,
      note: 'ทดสอบการเชื่อมต่อ Telegram (Test Telegram)'
    });
    return res;
  };

  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-200 flex flex-col">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        tradeLogCount={tradeLogs.length}
        onOpenTelegramModal={() => setTelegramModalOpen(true)}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-5 space-y-5">
        {/* Market Error Notice */}
        {marketError && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{marketError}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchMarketData(false)}
              className="px-3 py-1 font-semibold bg-rose-500/20 hover:bg-rose-500/30 rounded-md cursor-pointer shrink-0"
            >
              ลองใหม่
            </button>
          </div>
        )}

        {/* Toast Notification */}
        {toast && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              toast.ok
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/35 text-rose-300'
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="ปิดการแจ้งเตือน"
              className="p-1 hover:opacity-80 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {activeTab === 'terminal' && (
          <>
            <PriceSummaryCards
              evaluation={evaluation}
              quote={quote}
              usdThb={usdThb}
              multiplier={settings.multiplier}
              onChangeMultiplier={val => updateSettings({ multiplier: val })}
              secondsToNextRefresh={secondsToNextRefresh}
              isRefreshing={isRefreshing}
              onManualRefresh={() => fetchMarketData(false)}
            />

            <FourLayerFilters evaluation={evaluation} />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-8">
                <TradingChart
                  candles={candles}
                  evaluation={evaluation}
                  settings={settings}
                  isLoading={isLoadingMarket}
                />
              </div>
              <div className="lg:col-span-4">
                <SignalAutomationPanel
                  evaluation={evaluation}
                  settings={settings}
                  telegramEnvStatus={telegramEnvStatus}
                  morningReportSentToday={lastMorningReportDate === evaluation.thailandDateKey}
                  isSendingTelegram={isSendingTelegram}
                  onUpdateSettings={updateSettings}
                  onSendMorningReport={handleManualMorningReport}
                  onSendManualSignal={handleManualSignal}
                  onResetCooldown={() => {
                    setLastSignalAlertAt(0);
                    inFlightSignalRef.current = '';
                    showToast(true, 'รีเซ็ตสถานะ Cooldown เรียบร้อยแล้ว');
                  }}
                  onOpenTelegramModal={() => setTelegramModalOpen(true)}
                />
              </div>
            </div>
          </>
        )}

        {activeTab === 'tradelog' && (
          <TradeLogView
            logs={tradeLogs}
            onClearLogs={() => {
              setTradeLogs([]);
              showToast(true, 'ล้างประวัติ Trade Log ทั้งหมดแล้ว');
            }}
          />
        )}

        {activeTab === 'settings' && (
          <ScannerSettingsView
            settings={settings}
            onUpdateSettings={updateSettings}
            onResetDefaults={resetDefaults}
          />
        )}
      </main>

      <TelegramNotifyModal
        isOpen={telegramModalOpen}
        onClose={() => setTelegramModalOpen(false)}
        settings={settings}
        evaluation={evaluation}
        telegramEnvStatus={telegramEnvStatus}
        onUpdateSettings={updateSettings}
        onTestTelegram={handleTestTelegram}
      />
    </div>
  );
}

export default App;
