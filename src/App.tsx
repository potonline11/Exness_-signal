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
import type {
  LunaCandle,
  LunaEvaluation,
  LunaLogEntry,
  LunaTickerQuote
} from './types/luna';
import {
  DEFAULT_MEGOLD_SETTINGS,
  evaluateMeGoldMacro,
  formatTelegramMacroSellMessage,
  formatTelegramMacroSignalMessage,
  formatTelegramMorningReport,
  formatTelegramTestMessage,
  getThailandTimeInfo,
  playSignalChime
} from './utils/meGoldEngine';
import { evaluateBitkubLuna4H, formatTelegramLunaMessage } from './utils/lunaEngine';
import { Navbar, type AppTab } from './components/Navbar';
import { PriceSummaryCards } from './components/PriceSummaryCards';
import { TradePlanCards } from './components/TradePlanCards';
import { FourLayerFilters } from './components/FourLayerFilters';
import { TradingChart } from './components/TradingChart';
import { SignalAutomationPanel } from './components/SignalAutomationPanel';
import { TradeLogView } from './components/TradeLogView';
import { ScannerSettingsView } from './components/ScannerSettingsView';
import { TelegramNotifyModal } from './components/TelegramNotifyModal';
import { BitkubLunaView } from './components/BitkubLunaView';

const STORAGE_SETTINGS_KEY = 'megold_9999_macro_settings_v3';
const LEGACY_SETTINGS_KEYS = ['megold_9999_1h_settings_v2', 'megold_1h_settings_v1'];
const STORAGE_LOGS_KEY = 'megold_9999_macro_logs_v3';
const STORAGE_LAST_ALERT_KEY = 'megold_9999_macro_last_alert_at_v3';
const STORAGE_LAST_SELL_ALERT_KEY = 'megold_9999_macro_last_sell_alert_at_v3';
const STORAGE_MORNING_DATE_KEY = 'megold_9999_macro_last_morning_date_v3';
const STORAGE_LUNA_LOGS_KEY = 'megold_luna_4h_logs_v2';
const STORAGE_LUNA_LAST_BUY_AT_KEY = 'megold_luna_4h_last_buy_at_v2';
const REFRESH_INTERVAL_SEC = 60;

function loadStoredSettings(): MeGoldSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MeGoldSettings>;
      return {
        ...DEFAULT_MEGOLD_SETTINGS,
        ...parsed
      };
    }
    // Migrate user's saved Chat ID & automation toggles from earlier versions while adopting Macro defaults
    for (const key of LEGACY_SETTINGS_KEYS) {
      const legacyRaw = localStorage.getItem(key);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as Partial<MeGoldSettings>;
        return {
          ...DEFAULT_MEGOLD_SETTINGS,
          telegramChatId: legacy.telegramChatId || '',
          autoScanEnabled: legacy.autoScanEnabled ?? DEFAULT_MEGOLD_SETTINGS.autoScanEnabled,
          autoTelegramEnabled:
            legacy.autoTelegramEnabled ?? DEFAULT_MEGOLD_SETTINGS.autoTelegramEnabled,
          autoMorningReportEnabled:
            legacy.autoMorningReportEnabled ?? DEFAULT_MEGOLD_SETTINGS.autoMorningReportEnabled,
          soundEnabled: legacy.soundEnabled ?? DEFAULT_MEGOLD_SETTINGS.soundEnabled
        };
      }
    }
    return { ...DEFAULT_MEGOLD_SETTINGS };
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

function loadStoredLunaLogs(): LunaLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_LUNA_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 100) : [];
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
  const [lastSellSignalAlertAt, setLastSellSignalAlertAt] = useState<number>(() =>
    loadStoredNumber(STORAGE_LAST_SELL_ALERT_KEY)
  );
  const [lastMorningReportDate, setLastMorningReportDate] = useState<string>(() =>
    loadStoredString(STORAGE_MORNING_DATE_KEY)
  );

  const [candles4H, setCandles4H] = useState<Candle[]>([]);
  const [candles1D, setCandles1D] = useState<Candle[]>([]);
  const [quote, setQuote] = useState<XauSpotQuote | null>(null);
  const [usdThb, setUsdThb] = useState<UsdThbQuote | null>(null);
  const [isLoadingMarket, setIsLoadingMarket] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [marketError, setMarketError] = useState<string | null>(null);

  // Bitkub LUNA_THB 4H Scanner state (shares Telegram settings & 60s auto-refresh)
  const [lunaCandles, setLunaCandles] = useState<LunaCandle[]>([]);
  const [lunaTicker, setLunaTicker] = useState<LunaTickerQuote | null>(null);
  const [isLoadingLuna, setIsLoadingLuna] = useState<boolean>(true);
  const [isRefreshingLuna, setIsRefreshingLuna] = useState<boolean>(false);
  const [lunaError, setLunaError] = useState<string | null>(null);
  const [lunaLogs, setLunaLogs] = useState<LunaLogEntry[]>(loadStoredLunaLogs);
  const [lastLunaBuyAlertAt, setLastLunaBuyAlertAt] = useState<number>(() =>
    loadStoredNumber(STORAGE_LUNA_LAST_BUY_AT_KEY)
  );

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
  const inFlightSellSignalRef = useRef<string>('');
  const inFlightLunaRef = useRef<string>('');
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5000);
  }, []);

  // Persist non-secret settings in localStorage; keep Bot Token only in sessionStorage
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

  useEffect(() => {
    try {
      const sessToken = sessionStorage.getItem('megold_tg_session_token');
      if (sessToken) {
        setSettings(prev =>
          prev.telegramBotToken ? prev : { ...prev, telegramBotToken: sessToken }
        );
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
      localStorage.setItem(STORAGE_LAST_SELL_ALERT_KEY, String(lastSellSignalAlertAt));
    } catch {
      // Ignore
    }
  }, [lastSellSignalAlertAt]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MORNING_DATE_KEY, lastMorningReportDate);
    } catch {
      // Ignore
    }
  }, [lastMorningReportDate]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LUNA_LOGS_KEY, JSON.stringify(lunaLogs.slice(0, 100)));
    } catch {
      // Ignore
    }
  }, [lunaLogs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LUNA_LAST_BUY_AT_KEY, String(lastLunaBuyAlertAt));
    } catch {
      // Ignore
    }
  }, [lastLunaBuyAlertAt]);

  const updateSettings = useCallback((partial: Partial<MeGoldSettings>) => {
    setSettings(prev => ({ ...prev, ...partial }));
  }, []);

  const resetDefaults = useCallback(() => {
    setSettings(prev => ({
      ...DEFAULT_MEGOLD_SETTINGS,
      telegramBotToken: prev.telegramBotToken,
      telegramChatId: prev.telegramChatId
    }));
    showToast(
      true,
      'คืนค่ามาตรฐาน ME GOLD 99.99% Macro (ตัวคูณ 0.4901 · RSI ≤ 40 · Cooldown 24 ชม.) แล้ว'
    );
  }, [showToast]);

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

  // Fetch real-time 4H & 1D XAUUSD + USD/THB macro market data
  const fetchMarketData = useCallback(async (isInitial = false) => {
    if (!isInitial) setIsRefreshing(true);
    try {
      const res = await fetch('/api/market/megold', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'ไม่สามารถดึงข้อมูลราคาตลาดได้');
      }
      setCandles4H(Array.isArray(data.candles4H) ? data.candles4H : []);
      setCandles1D(Array.isArray(data.candles1D) ? data.candles1D : []);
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

  // Fetch real-time Bitkub LUNA_THB 4H candles (250+ bars) + live ticker via server proxy
  const fetchLunaData = useCallback(async (isInitial = false) => {
    if (!isInitial) setIsRefreshingLuna(true);
    try {
      const res = await fetch('/api/market/bitkub-luna', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'ไม่สามารถดึงข้อมูล Bitkub LUNA_THB ได้');
      }
      setLunaCandles(Array.isArray(data.candles) ? data.candles : []);
      setLunaTicker(data.ticker || null);
      setLunaError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ดึงข้อมูล Bitkub LUNA_THB ไม่สำเร็จ';
      setLunaError(msg);
    } finally {
      setIsLoadingLuna(false);
      setIsRefreshingLuna(false);
    }
  }, []);

  useEffect(() => {
    fetchMarketData(true);
    fetchLunaData(true);
  }, [fetchMarketData, fetchLunaData]);

  // 1-second clock & shared 60-second auto-refresh countdown for both ME GOLD and Bitkub LUNA
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
      setSecondsToNextRefresh(prev => {
        if (!settings.autoScanEnabled) return prev;
        if (prev <= 1) {
          fetchMarketData(false);
          fetchLunaData(false);
          return REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [settings.autoScanEnabled, fetchMarketData, fetchLunaData]);

  // Core Macro Trend (1D Trend + 4H Dip Entry + 1D Overbought Macro Sell) Evaluation
  const evaluation: MeGoldEvaluation = useMemo(() => {
    return evaluateMeGoldMacro({
      candles4H,
      candles1D,
      xauUsdPrice: quote?.bid ?? 0,
      usdThbRate: usdThb?.rate ?? 0,
      settings,
      lastSignalAlertAt,
      lastSellSignalAlertAt,
      nowMs: nowTick
    });
  }, [candles4H, candles1D, quote, usdThb, settings, lastSignalAlertAt, lastSellSignalAlertAt, nowTick]);

  // Bitkub LUNA_THB 4H Strict Major Trend Evaluation (Single TP +25%, No SL, 24h Cooldown)
  const lunaEvaluation: LunaEvaluation = useMemo(() => {
    return evaluateBitkubLuna4H({
      candles: lunaCandles,
      liveLastPrice: lunaTicker?.last ?? 0,
      lastBuyAlertAt: lastLunaBuyAlertAt,
      nowMs: nowTick
    });
  }, [lunaCandles, lunaTicker, lastLunaBuyAlertAt, nowTick]);

  // Auto-reset LUNA 24h anti-spam cooldown if price resets below EMA 200 (starts clean new cycle)
  useEffect(() => {
    if (lunaEvaluation.ready && lunaEvaluation.isBelowEma200 && lastLunaBuyAlertAt > 0) {
      setLastLunaBuyAlertAt(0);
      inFlightLunaRef.current = '';
    }
  }, [lunaEvaluation.ready, lunaEvaluation.isBelowEma200, lastLunaBuyAlertAt]);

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
        ema50_1D: evalSnap.ema50_1D,
        ema200_1D: evalSnap.ema200_1D,
        ema50_4H: evalSnap.ema50_4H,
        rsiPrev4H: evalSnap.rsiPrev4H,
        rsiCurr4H: evalSnap.rsiCurr4H,
        rsiPrev1D: evalSnap.rsiPrev1D,
        rsiCurr1D: evalSnap.rsiCurr1D,
        bbLower4H: evalSnap.bbLower4H,
        bbUpper1D: evalSnap.bbUpper1D,
        tp1Baht: evalSnap.tradePlan.tp1Baht,
        tp2Baht: evalSnap.tradePlan.tp2Baht,
        telegramSent,
        telegramStatus,
        note
      };
      setTradeLogs(prev => [entry, ...prev].slice(0, 200));
    },
    [settings.multiplier]
  );

  const appendLunaLog = useCallback(
    (params: {
      type: LunaLogEntry['type'];
      evalSnap: LunaEvaluation;
      telegramSent: boolean;
      telegramStatus: string;
      reason: string;
    }) => {
      const { type, evalSnap, telegramSent, telegramStatus, reason } = params;
      const thNow = getThailandTimeInfo();
      const entry: LunaLogEntry = {
        id: `luna_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        thailandTime: `${thNow.dateKey} ${thNow.timeText}`,
        type,
        price: evalSnap.lastPrice,
        trendLabel: evalSnap.trendLabel,
        rsiCurr: evalSnap.rsiCurr,
        volumeRatio: evalSnap.volumeRatio,
        tp: evalSnap.tradePlan.tp,
        telegramSent,
        telegramStatus,
        reason
      };
      setLunaLogs(prev => [entry, ...prev].slice(0, 100));
    },
    []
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

  // Automatic Morning Summary Report (09:30 - 09:45 Asia/Bangkok, weekdays only)
  useEffect(() => {
    if (!settings.autoMorningReportEnabled || !evaluation.ready) return;
    if (evaluation.isWeekendClosed) return;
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
        note: 'รายงานสรุปรอบเช้าเทรนด์มหภาคอัตโนมัติ (09:30–09:45 น.)'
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

  // Automatic STRONG MACRO BUY Alert + 24H Buy Cooldown + Weekend Guard
  useEffect(() => {
    if (!evaluation.ready || evaluation.isWeekendClosed) return;
    if (!evaluation.allPassed) return;
    if (evaluation.cooldownActive) return;

    const signalKey = `MACRO_BUY_${evaluation.evaluatedBarTime}`;
    if (inFlightSignalRef.current === signalKey) return;
    inFlightSignalRef.current = signalKey;

    setLastSignalAlertAt(Date.now());
    if (settings.soundEnabled) playSignalChime('STRONG_MACRO_BUY');

    if (settings.autoTelegramEnabled && hasTelegramConfigured) {
      const msg = formatTelegramMacroSignalMessage({ evaluation, settings });
      sendTelegramMessage(msg).then(res => {
        appendTradeLog({
          type: 'STRONG_MACRO_BUY',
          evalSnap: evaluation,
          telegramSent: res.ok,
          telegramStatus: res.message,
          note: `สัญญาณ STRONG MACRO BUY ผ่านครบ 4 ชั้น (เริ่ม Cooldown ฝั่งซื้อ ${settings.cooldownHours} ชม.)`
        });
        showToast(
          res.ok,
          res.ok
            ? `ส่งสัญญาณ STRONG MACRO BUY เข้า Telegram และเริ่ม Cooldown ${settings.cooldownHours} ชม. แล้ว`
            : `พบสัญญาณ STRONG MACRO BUY แต่ส่ง Telegram ไม่สำเร็จ: ${res.message}`
        );
      });
    } else {
      appendTradeLog({
        type: 'STRONG_MACRO_BUY',
        evalSnap: evaluation,
        telegramSent: false,
        telegramStatus: 'ปิดการส่งอัตโนมัติหรือยังไม่ได้ตั้งค่า Telegram',
        note: `พบสัญญาณ STRONG MACRO BUY บนหน้าจอ (เริ่ม Cooldown ฝั่งซื้อ ${settings.cooldownHours} ชม.)`
      });
      showToast(true, 'ตรวจพบสัญญาณ STRONG MACRO BUY ผ่านครบ 4 ชั้นและบันทึกลง Trade Log แล้ว');
    }
  }, [
    evaluation,
    settings,
    hasTelegramConfigured,
    sendTelegramMessage,
    appendTradeLog,
    showToast
  ]);

  // Automatic MACRO SELL (1D Overbought RSI >= 78) Alert + Independent 24H Sell Cooldown + Weekend Guard
  useEffect(() => {
    if (!evaluation.ready || evaluation.isWeekendClosed) return;
    if (!evaluation.macroSellReady) return;
    if (evaluation.sellCooldownActive) return;

    const sellKey = `MACRO_SELL_${evaluation.evaluated1DBarTime}`;
    if (inFlightSellSignalRef.current === sellKey) return;
    inFlightSellSignalRef.current = sellKey;

    setLastSellSignalAlertAt(Date.now());
    if (settings.soundEnabled) playSignalChime('MACRO_SELL');

    if (settings.autoTelegramEnabled && hasTelegramConfigured) {
      const msg = formatTelegramMacroSellMessage({ evaluation, settings });
      sendTelegramMessage(msg).then(res => {
        appendTradeLog({
          type: 'MACRO_SELL',
          evalSnap: evaluation,
          telegramSent: res.ok,
          telegramStatus: res.message,
          note: `สัญญาณขายทำกำไรรอบใหญ่ 1D Overbought (RSI ${evaluation.rsiPrev1D.toFixed(1)} → ${evaluation.rsiCurr1D.toFixed(1)})`
        });
        showToast(
          res.ok,
          res.ok
            ? `ส่งสัญญาณ MACRO SELL (1D Overbought) เข้า Telegram และเริ่ม Cooldown ฝั่งขาย ${settings.cooldownHours} ชม. แล้ว`
            : `พบสัญญาณ MACRO SELL แต่ส่ง Telegram ไม่สำเร็จ: ${res.message}`
        );
      });
    } else {
      appendTradeLog({
        type: 'MACRO_SELL',
        evalSnap: evaluation,
        telegramSent: false,
        telegramStatus: 'ปิดการส่งอัตโนมัติหรือยังไม่ได้ตั้งค่า Telegram',
        note: `พบสัญญาณขายรอบใหญ่ 1D Overbought บนหน้าจอ (เริ่ม Cooldown ฝั่งขาย ${settings.cooldownHours} ชม.)`
      });
      showToast(true, 'ตรวจพบสัญญาณ MACRO SELL (1D Overbought) และบันทึกลง Trade Log แล้ว');
    }
  }, [
    evaluation,
    settings,
    hasTelegramConfigured,
    sendTelegramMessage,
    appendTradeLog,
    showToast
  ]);

  // Strict Silent Mode Auto-Scanner for Bitkub LUNA/THB 4H:
  // NEVER auto-sends during downtrend/sideways/No Buy Signal.
  // ONLY triggers when ALL 4 Major Uptrend Buy conditions pass AND 24h anti-spam cooldown is inactive.
  useEffect(() => {
    if (!lunaEvaluation.ready) return;
    if (!lunaEvaluation.autoAlertReady) return;

    const cycleKey = `LUNA_4H_BUY_${lunaEvaluation.evaluatedBarTime}`;
    if (inFlightLunaRef.current === cycleKey) return;

    inFlightLunaRef.current = cycleKey;
    setLastLunaBuyAlertAt(Date.now());

    if (settings.soundEnabled) {
      playSignalChime('STRONG_MACRO_BUY');
    }

    if (settings.autoTelegramEnabled && hasTelegramConfigured) {
      const msg = formatTelegramLunaMessage({
        evaluation: lunaEvaluation
      });
      sendTelegramMessage(msg).then(res => {
        appendLunaLog({
          type: 'BUY',
          evalSnap: lunaEvaluation,
          telegramSent: res.ok,
          telegramStatus: res.message,
          reason: lunaEvaluation.signalReason
        });
        showToast(
          res.ok,
          res.ok
            ? 'ส่งสัญญาณ Bitkub LUNA/THB (SPOT BUY +25% · ไม่มี SL) เข้า Telegram และเริ่ม Cooldown 24 ชม. แล้ว'
            : `พบสัญญาณ LUNA/THB (SPOT BUY) แต่ส่ง Telegram ไม่สำเร็จ: ${res.message}`
        );
      });
    } else {
      appendLunaLog({
        type: 'BUY',
        evalSnap: lunaEvaluation,
        telegramSent: false,
        telegramStatus: 'ปิดการส่งอัตโนมัติหรือยังไม่ได้ตั้งค่า Telegram',
        reason: lunaEvaluation.signalReason
      });
      showToast(true, 'ตรวจพบสัญญาณ Bitkub LUNA/THB (SPOT BUY ครบ 4 เงื่อนไข) แล้ว');
    }
  }, [
    lunaEvaluation,
    settings.autoTelegramEnabled,
    settings.soundEnabled,
    hasTelegramConfigured,
    sendTelegramMessage,
    appendLunaLog,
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

  const handleManualMacroBuy = async () => {
    if (!evaluation.ready) return;
    const msg = formatTelegramMacroSignalMessage({
      evaluation,
      settings,
      isManualTest: true
    });
    const res = await sendTelegramMessage(msg);
    appendTradeLog({
      type: 'STRONG_MACRO_BUY',
      evalSnap: evaluation,
      telegramSent: res.ok,
      telegramStatus: res.message,
      note: 'ทดสอบส่งสัญญาณ STRONG MACRO BUY (+10% / +20%) ด้วยตนเอง'
    });
    if (res.ok && settings.soundEnabled) playSignalChime('STRONG_MACRO_BUY');
    showToast(res.ok, res.ok ? 'ทดสอบส่งสัญญาณ STRONG MACRO BUY เข้า Telegram สำเร็จ' : res.message);
  };

  const handleManualMacroSell = async () => {
    if (!evaluation.ready) return;
    const msg = formatTelegramMacroSellMessage({
      evaluation,
      settings,
      isManualTest: true
    });
    const res = await sendTelegramMessage(msg);
    appendTradeLog({
      type: 'MACRO_SELL',
      evalSnap: evaluation,
      telegramSent: res.ok,
      telegramStatus: res.message,
      note: 'ทดสอบส่งสัญญาณ MACRO SELL (1D Overbought) ด้วยตนเอง'
    });
    if (res.ok && settings.soundEnabled) playSignalChime('MACRO_SELL');
    showToast(res.ok, res.ok ? 'ทดสอบส่งสัญญาณ MACRO SELL (1D Overbought) เข้า Telegram สำเร็จ' : res.message);
  };

  const handleTestLunaAlert = async () => {
    if (!lunaEvaluation.ready) return;
    const msg = formatTelegramLunaMessage({
      evaluation: lunaEvaluation,
      isManualTest: true
    });
    const res = await sendTelegramMessage(msg);
    appendLunaLog({
      type: 'TEST_BUY',
      evalSnap: lunaEvaluation,
      telegramSent: res.ok,
      telegramStatus: res.message,
      reason: 'ส่งรายงานทดสอบ Bitkub LUNA/THB (4H Single TP +25% · ไม่มี SL)'
    });
    if (res.ok && settings.soundEnabled) {
      playSignalChime('STRONG_MACRO_BUY');
    }
    showToast(
      res.ok,
      res.ok ? 'ส่งรายงาน Bitkub LUNA/THB (4H) เข้า Telegram สำเร็จ' : res.message
    );
  };

  // Context-aware Telegram test/report sender based on activeTab
  const handleTestTelegram = async (botToken: string, chatId: string) => {
    if (activeTab === 'luna') {
      const msg = formatTelegramLunaMessage({
        evaluation: lunaEvaluation,
        isManualTest: true
      });
      const res = await sendTelegramMessage(msg, botToken, chatId);
      appendLunaLog({
        type: 'TEST_BUY',
        evalSnap: lunaEvaluation,
        telegramSent: res.ok,
        telegramStatus: res.message,
        reason: 'ส่งรายงาน Bitkub LUNA/THB (4H) ผ่านปุ่ม Telegram ด้านบน'
      });
      return res;
    }

    const msg = formatTelegramTestMessage({ evaluation, settings });
    const res = await sendTelegramMessage(msg, botToken, chatId);
    appendTradeLog({
      type: 'TEST',
      evalSnap: evaluation,
      telegramSent: res.ok,
      telegramStatus: res.message,
      note: 'ส่งรายงานทดสอบ ME GOLD 99.99% ผ่านปุ่ม Telegram'
    });
    return res;
  };

  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-200 flex flex-col overflow-x-hidden">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        tradeLogCount={tradeLogs.length}
        onOpenTelegramModal={() => setTelegramModalOpen(true)}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-4 lg:px-6 pt-3.5 sm:pt-5 pb-24 md:pb-6 space-y-4 sm:space-y-5">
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

            <TradePlanCards evaluation={evaluation} />

            <FourLayerFilters evaluation={evaluation} />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-8">
                <TradingChart
                  candles4H={candles4H}
                  candles1D={candles1D}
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
                  onSendManualMacroBuy={handleManualMacroBuy}
                  onSendManualMacroSell={handleManualMacroSell}
                  onResetCooldown={() => {
                    setLastSignalAlertAt(0);
                    inFlightSignalRef.current = '';
                    showToast(true, 'รีเซ็ตสถานะ Cooldown ฝั่งซื้อ 24 ชม. เรียบร้อยแล้ว');
                  }}
                  onResetSellCooldown={() => {
                    setLastSellSignalAlertAt(0);
                    inFlightSellSignalRef.current = '';
                    showToast(true, 'รีเซ็ตสถานะ Cooldown ฝั่งขาย 24 ชม. เรียบร้อยแล้ว');
                  }}
                  onOpenTelegramModal={() => setTelegramModalOpen(true)}
                />
              </div>
            </div>
          </>
        )}

        {activeTab === 'luna' && (
          <BitkubLunaView
            candles={lunaCandles}
            ticker={lunaTicker}
            evaluation={lunaEvaluation}
            settings={settings}
            telegramEnvStatus={telegramEnvStatus}
            logs={lunaLogs}
            isLoading={isLoadingLuna}
            isRefreshing={isRefreshingLuna}
            error={lunaError}
            secondsToNextRefresh={secondsToNextRefresh}
            isSendingTelegram={isSendingTelegram}
            onManualRefresh={() => fetchLunaData(false)}
            onTestLunaAlert={handleTestLunaAlert}
            onResetCooldown={() => {
              setLastLunaBuyAlertAt(0);
              inFlightLunaRef.current = '';
              showToast(true, 'รีเซ็ต Cooldown 24 ชม. ของ Bitkub LUNA/THB เรียบร้อยแล้ว');
            }}
            onClearLogs={() => {
              setLunaLogs([]);
              showToast(true, 'ล้างประวัติสัญญาณ LUNA/THB แล้ว');
            }}
            onOpenTelegramModal={() => setTelegramModalOpen(true)}
          />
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
        activeTab={activeTab}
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
