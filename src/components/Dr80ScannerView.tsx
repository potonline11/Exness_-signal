import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BellOff,
  CheckCircle2,
  Clock,
  Moon,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Target,
  Trash2,
  Wallet
} from 'lucide-react';
import type {
  Dr80ActivePosition,
  Dr80EventLogEntry,
  Dr80ScanResponse,
  Dr80StockScanResult
} from '../types/dr80';
import type { MeGoldSettings, TelegramEnvStatus } from '../types/trading';
import { computeDr80MyPosition } from '../utils/dr80Engine';

interface Dr80ScannerViewProps {
  scanData: Dr80ScanResponse | null;
  activePositions: Record<string, Dr80ActivePosition>;
  costBasisMap: Record<string, number>;
  logs: Dr80EventLogEntry[];
  settings: MeGoldSettings;
  telegramEnvStatus: TelegramEnvStatus;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  secondsToNextRefresh: number;
  isSendingTelegram: boolean;
  onScanNow: () => void;
  onTestDr80Telegram: () => void;
  onOpenTelegramModal: () => void;
  onSaveCostBasis: (symbol: string, costThb: number) => void;
  onClearCostBasis: (symbol: string) => void;
  onClearLogs: () => void;
}

function getStatusMeta(
  status: Dr80StockScanResult['status'],
  isBuyTopPick: boolean,
  isWatchlistLeader: boolean
) {
  switch (status) {
    case 'BUY':
      return {
        label: 'TOP 1 BUY',
        textClass: 'text-emerald-400',
        borderClass: isBuyTopPick
          ? 'border-emerald-500/60 bg-emerald-500/5'
          : 'border-emerald-500/40 bg-emerald-500/5'
      };
    case 'TP_HIT':
      return {
        label: 'TP HIT (+25%)',
        textClass: 'text-amber-300',
        borderClass: 'border-amber-500/50 bg-amber-500/5'
      };
    case 'HOLDING':
      return {
        label: 'HOLDING',
        textClass: 'text-sky-400',
        borderClass: isWatchlistLeader
          ? 'border-sky-400/50 bg-[#111827]'
          : 'border-sky-500/40 bg-[#111827]'
      };
    case 'ERROR':
      return {
        label: 'FETCH ERROR',
        textClass: 'text-rose-400',
        borderClass: 'border-rose-500/35 bg-[#111827]'
      };
    default:
      return {
        label: 'WAIT',
        textClass: 'text-slate-400',
        borderClass: isWatchlistLeader
          ? 'border-sky-400/40 bg-[#111827]'
          : 'border-slate-800 bg-[#111827]'
      };
  }
}

function getScoreColor(score: number): { text: string; bar: string } {
  if (score >= 70) return { text: 'text-emerald-400', bar: 'bg-emerald-400' };
  if (score >= 45) return { text: 'text-amber-300', bar: 'bg-amber-400' };
  return { text: 'text-slate-300', bar: 'bg-slate-500' };
}

function getLogEventLabel(event: Dr80EventLogEntry['event']): { label: string; color: string } {
  switch (event) {
    case 'BUY':
      return { label: 'TOP 1 BUY', color: 'text-emerald-400' };
    case 'TP_HIT':
      return { label: 'TP HIT (+25%)', color: 'text-amber-300' };
    default:
      return { label: 'TEST REPORT', color: 'text-sky-400' };
  }
}

export const Dr80ScannerView: React.FC<Dr80ScannerViewProps> = ({
  scanData,
  activePositions,
  costBasisMap,
  logs,
  settings,
  telegramEnvStatus,
  isLoading,
  isRefreshing,
  error,
  secondsToNextRefresh,
  isSendingTelegram,
  onScanNow,
  onTestDr80Telegram,
  onOpenTelegramModal,
  onSaveCostBasis,
  onClearCostBasis,
  onClearLogs
}) => {
  const [draftCosts, setDraftCosts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const [sym, val] of Object.entries(costBasisMap)) {
      if (Number.isFinite(val) && val > 0) init[sym] = String(val);
    }
    return init;
  });

  useEffect(() => {
    setDraftCosts(prev => {
      const next = { ...prev };
      for (const [sym, val] of Object.entries(costBasisMap)) {
        if (Number.isFinite(val) && val > 0 && next[sym] === undefined) {
          next[sym] = String(val);
        }
      }
      return next;
    });
  }, [costBasisMap]);

  const stocks = scanData?.stocks ?? [];
  const session = scanData?.session;
  const usdThb = scanData?.usdThb;
  const portfolioCount = Object.keys(costBasisMap).length;
  const topBuyStock = stocks.find(s => s.ok && s.isTopPick && s.status === 'BUY') ?? null;
  const watchlistLeaderStock = !topBuyStock
    ? stocks.find(s => s.ok && (Boolean(s.isWatchlistTop) || s.opportunityRank === 1)) ??
      stocks[0] ??
      null
    : null;
  const leaderStock = topBuyStock ?? watchlistLeaderStock;

  const hasDrTelegram =
    Boolean(
      settings.telegramBotToken.trim() &&
        (settings.telegramChatIdDr?.trim() || settings.telegramChatId.trim())
    ) || Boolean(telegramEnvStatus.configuredDrViaEnv || telegramEnvStatus.configuredViaEnv);

  const handleSaveInput = (symbol: string) => {
    const raw = (draftCosts[symbol] ?? '').trim();
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const rounded = Number(parsed.toFixed(2));
    setDraftCosts(prev => ({ ...prev, [symbol]: String(rounded) }));
    onSaveCostBasis(symbol, rounded);
  };

  const handleClearInput = (symbol: string) => {
    setDraftCosts(prev => {
      const next = { ...prev };
      delete next[symbol];
      return next;
    });
    onClearCostBasis(symbol);
  };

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
            onClick={onScanNow}
            className="px-3 py-1 font-semibold bg-rose-500/20 hover:bg-rose-500/30 rounded-md cursor-pointer shrink-0"
          >
            ลองใหม่
          </button>
        </div>
      )}

      {/* Row 1: 3-Card Header Strip (Night Session & Scan Controls | Top 1 Leader & USD/THB | Balanced Uptrend Rules) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
        {/* Card 1: Night Session Filter + Quick Actions */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-400">
                DR80 Scanner · Top 1 Best Pick (Spot Buy-Only)
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <Moon
                  className={`w-5 h-5 shrink-0 ${
                    session?.isNightSession ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                />
                <span
                  className={`text-lg sm:text-xl font-bold leading-tight ${
                    session?.isNightSession ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {session
                    ? session.isNightSession
                      ? 'Night Session เปิดสแกน'
                      : 'นอกเวลา Night Session'
                    : 'กำลังเชื่อมต่อข้อมูล...'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400 font-mono-numbers">
                {session
                  ? `วัน${session.thailandDayName} ${session.thailandDateKey} · ${session.thailandTimeText} น.`
                  : 'ช่วงสแกนอัตโนมัติ 19:00 – 03:00 น. (จันทร์–ศุกร์)'}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onScanNow}
              disabled={isRefreshing}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs sm:text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'กำลังสแกน...' : 'สแกนทันที'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenTelegramModal}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs sm:text-sm font-medium text-slate-200 bg-[#0b0f17] hover:bg-slate-800 border border-slate-700/90 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5 text-amber-400" />
              <span>ตั้งค่า Telegram</span>
            </button>
          </div>
        </div>

        {/* Card 2: Top 1 Opportunity Leader + Live USD/THB + My Portfolio Count */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-medium text-slate-400">
                {topBuyStock ? '🏆 TOP PICK (BUY)' : '👀 WATCHLIST #1'}
              </p>
              <div className="mt-1.5 flex items-baseline gap-1.5 font-mono-numbers">
                <span
                  className={`text-xl sm:text-2xl font-bold ${
                    topBuyStock ? 'text-amber-300' : 'text-sky-300'
                  }`}
                >
                  {leaderStock ? leaderStock.symbol : '--'}
                </span>
                {leaderStock && (
                  <span className="text-sm font-semibold text-emerald-400">
                    {leaderStock.opportunityScore}%
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                {portfolioCount > 0
                  ? `บันทึกพอร์ตแล้ว ${portfolioCount} / 5 หุ้น`
                  : 'กรอกราคาทุนในการ์ดเพื่อติดตาม P/L'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">ค่าเงินบาท USD/THB</p>
              <div className="mt-1.5 text-xl sm:text-2xl font-bold text-white font-mono-numbers">
                {usdThb && usdThb.rate > 0 ? usdThb.rate.toFixed(3) : '--.---'}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                {usdThb?.source || 'Real-time FX'}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              {hasDrTelegram ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400 font-medium">
                    Telegram DR พร้อมส่ง
                    {telegramEnvStatus.maskedChatIdDr ? ` (${telegramEnvStatus.maskedChatIdDr})` : ''}
                  </span>
                </>
              ) : (
                <>
                  <BellOff className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-amber-300 font-medium">ยังไม่ตั้งค่า TELEGRAM_CHAT_ID_DR</span>
                </>
              )}
            </span>
            <span className="font-mono-numbers text-slate-500">
              {settings.autoScanEnabled ? `อัปเดตใน ${secondsToNextRefresh} วิ` : 'โหมดแมนนวล'}
            </span>
          </div>
        </div>

        {/* Card 3: Balanced Uptrend Filter + Top 1 Pick Rules */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-white">Balanced Uptrend Filter (Top 1 Pick)</h2>
            <span className="text-[11px] font-mono-numbers text-emerald-400 font-semibold">
              Single TP +25.0%
            </span>
          </div>
          <div className="space-y-1.5 text-xs text-slate-300">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">1. Major Trend (1D หุ้นแม่)</span>
              <span className="font-mono-numbers text-slate-200">Close &gt; EMA 200</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">2. Trend Strength (1D)</span>
              <span className="font-mono-numbers text-slate-200">ADX (14) ≥ 20</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">3. Pullback Entry (4H)</span>
              <span className="font-mono-numbers text-slate-200">RSI 40–55 + ปิดกลับตัวขึ้น</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">4. คัดแจ้งเตือนอัตโนมัติ</span>
              <span className="text-amber-300 font-medium">เฉพาะ Top 1 Pick ตัวเดียว</span>
            </div>
          </div>
          <div className="pt-2.5 border-t border-slate-800/80 text-[11px] text-slate-500">
            คะแนน 0–100% จาก ADX (35) · RSI Upside (35) · EMA50/200 Momentum (30)
          </div>
        </div>
      </section>

      {/* Row 2: 5 DR80 Stock Cards sorted by Opportunity Score + My Position Tracker */}
      <section aria-label="DR80 Stock Watchlist">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-white">
            เปรียบเทียบ Opportunity Score &amp; ติดตามพอร์ตหุ้น DR80 ทั้ง 5 ตัว
          </h2>
          <span className="text-xs text-slate-400 font-mono-numbers">
            Spot Buy-Only · Single TP +25% · ไม่มี SL
          </span>
        </div>

        {isLoading && stocks.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4].map(idx => (
              <div
                key={idx}
                className="bg-[#111827] border border-slate-800 rounded-xl p-5 h-[420px] animate-pulse flex flex-col justify-between"
              >
                <div className="h-5 w-36 bg-slate-800 rounded" />
                <div className="h-10 w-48 bg-slate-800 rounded" />
                <div className="h-12 bg-slate-800/80 rounded-lg" />
                <div className="grid grid-cols-3 gap-2">
                  <div className="h-14 bg-slate-800/80 rounded-lg" />
                  <div className="h-14 bg-slate-800/80 rounded-lg" />
                  <div className="h-14 bg-slate-800/80 rounded-lg" />
                </div>
                <div className="h-24 bg-slate-800/70 rounded-lg" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {stocks.map(stock => {
              const isBuyTopPick = stock.ok && stock.isTopPick && stock.status === 'BUY';
              const isWatchlistLeader =
                !topBuyStock &&
                stock.ok &&
                (Boolean(stock.isWatchlistTop) || stock.opportunityRank === 1);
              const statusMeta = getStatusMeta(stock.status, isBuyTopPick, isWatchlistLeader);
              const scorePalette = getScoreColor(stock.opportunityScore ?? 0);
              const savedCost = costBasisMap[stock.symbol];
              const myPos = computeDr80MyPosition(
                savedCost,
                stock.drPriceThb,
                stock.tradePlan.tpPct
              );
              const trackedPosition = activePositions[stock.symbol] || stock.activePosition;
              const isDrUp = stock.drChangePct >= 0;
              const isParentUp = stock.parentChangePct >= 0;
              const { indicators, filters, tradePlan, scoreBreakdown } = stock;

              const displayEntryThb = myPos ? myPos.costBasisThb : tradePlan.entryThb;
              const displayTpThb = myPos ? myPos.tpThb : tradePlan.tpThb;
              const draftVal = draftCosts[stock.symbol] ?? (savedCost ? String(savedCost) : '');
              const parsedDraft = Number(draftVal);
              const canSaveDraft = Number.isFinite(parsedDraft) && parsedDraft > 0;
              const isPnlPositive = (myPos?.pnlPct ?? 0) >= 0;

              return (
                <article
                  key={stock.symbol}
                  className={`border rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3.5 transition-colors ${statusMeta.borderClass}`}
                >
                  {/* Card Header: Symbol + TOP PICK / WATCHLIST #1 Badge + Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base sm:text-lg font-bold text-white tracking-tight">
                          {stock.symbol}
                        </h3>
                        <span className="text-xs font-mono-numbers text-slate-400">
                          {stock.ticker}
                        </span>
                        {isBuyTopPick ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-bold tracking-wide text-slate-950 bg-amber-400 rounded-md whitespace-nowrap">
                            🏆 TOP PICK
                          </span>
                        ) : isWatchlistLeader ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold tracking-wide text-sky-300 bg-sky-500/15 border border-sky-500/35 rounded-md whitespace-nowrap">
                            👀 WATCHLIST #1
                          </span>
                        ) : (
                          <span className="text-[11px] font-mono-numbers text-slate-500">
                            #{stock.opportunityRank || '-'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">{stock.name}</p>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`text-xs font-bold font-mono-numbers ${statusMeta.textClass}`}>
                        {statusMeta.label}
                      </div>
                      {(myPos || trackedPosition) && (
                        <div
                          className={`text-[11px] font-mono-numbers font-semibold mt-0.5 ${
                            (myPos ? myPos.pnlPct : stock.pnlPct) >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          P&amp;L {(myPos ? myPos.pnlPct : stock.pnlPct) >= 0 ? '+' : ''}
                          {(myPos ? myPos.pnlPct : stock.pnlPct).toFixed(2)}%
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Opportunity Score (0 - 100%) Comparison Bar */}
                  <div className="p-2.5 rounded-lg bg-[#0d131f] border border-slate-800/90 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400 font-medium">Opportunity Score</span>
                      <span className={`font-bold font-mono-numbers ${scorePalette.text}`}>
                        {stock.opportunityScore ?? 0}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${scorePalette.bar}`}
                        style={{ width: `${Math.min(100, Math.max(0, stock.opportunityScore ?? 0))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 font-mono-numbers">
                      <span>ADX {scoreBreakdown?.trendStrengthScore ?? 0}/35</span>
                      <span>RSI Upside {scoreBreakdown?.upsideRoomScore ?? 0}/35</span>
                      <span>EMA {scoreBreakdown?.momentumScore ?? 0}/30</span>
                    </div>
                  </div>

                  {/* Prices: DR (THB) & Parent Stock (USD) */}
                  <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-800/80">
                    <div>
                      <div className="text-[11px] text-slate-400">ราคา DR ({stock.drSymbol})</div>
                      <div className="mt-1 flex items-baseline gap-1 font-mono-numbers">
                        <span className="text-xl sm:text-2xl font-bold text-amber-300">
                          {stock.ok ? stock.drPriceThb.toFixed(2) : '--'}
                        </span>
                        <span className="text-xs text-slate-400">บ.</span>
                      </div>
                      <div
                        className={`mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-mono-numbers font-medium ${
                          isDrUp ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isDrUp ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : (
                          <ArrowDownRight className="w-3 h-3" />
                        )}
                        {isDrUp ? '+' : ''}
                        {stock.drChangePct.toFixed(2)}%
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-400">หุ้นแม่สหรัฐฯ ({stock.ticker})</div>
                      <div className="mt-1 flex items-baseline gap-1 font-mono-numbers">
                        <span className="text-xl sm:text-2xl font-bold text-white">
                          {stock.ok ? `$${stock.parentPriceUsd.toFixed(2)}` : '--'}
                        </span>
                      </div>
                      <div
                        className={`mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-mono-numbers font-medium ${
                          isParentUp ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isParentUp ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : (
                          <ArrowDownRight className="w-3 h-3" />
                        )}
                        {isParentUp ? '+' : ''}
                        {stock.parentChangePct.toFixed(2)}%
                      </div>
                    </div>
                  </div>

                  {/* 3 Technical Filter Cells: 1D > EMA200 | 1D ADX >= 20 | 4H RSI 40-55 */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 rounded-lg bg-[#0d131f] border border-slate-800/90">
                      <div className="text-[10px] text-slate-400">1D &gt; EMA200</div>
                      <div
                        className={`mt-1 text-xs font-bold ${
                          filters.majorTrend1D ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {filters.majorTrend1D ? 'UPTREND' : 'BELOW'}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-500 font-mono-numbers truncate">
                        {scoreBreakdown?.distEma200Pct !== null &&
                        scoreBreakdown?.distEma200Pct !== undefined
                          ? `${scoreBreakdown.distEma200Pct >= 0 ? '+' : ''}${scoreBreakdown.distEma200Pct.toFixed(1)}%`
                          : '--'}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#0d131f] border border-slate-800/90">
                      <div className="text-[10px] text-slate-400">1D ADX (14)</div>
                      <div
                        className={`mt-1 text-xs font-bold font-mono-numbers ${
                          filters.adxStrength ? 'text-emerald-400' : 'text-slate-300'
                        }`}
                      >
                        {indicators.adx1D !== null ? indicators.adx1D.toFixed(1) : '--'}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-500">
                        {filters.adxStrength ? 'ผ่าน ≥ 20' : 'ต่ำกว่า 20'}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#0d131f] border border-slate-800/90">
                      <div className="text-[10px] text-slate-400">4H RSI (14)</div>
                      <div
                        className={`mt-1 text-xs font-bold font-mono-numbers ${
                          filters.entryTrigger4H
                            ? 'text-emerald-400'
                            : filters.rsiPullback4H
                            ? 'text-amber-300'
                            : 'text-slate-300'
                        }`}
                      >
                        {indicators.rsi4H !== null ? indicators.rsi4H.toFixed(1) : '--'}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                        {filters.entryTrigger4H
                          ? '40–55 + กลับตัว'
                          : filters.rsiPullback4H
                          ? 'รอ 4H ปิดขึ้น'
                          : 'กรอบ 40–55'}
                      </div>
                    </div>
                  </div>

                  {/* Trade Plan: Entry & Single TP (+25.0%) ONLY — Auto-calculated from Cost Basis if entered */}
                  <div className="p-3 rounded-lg bg-[#0d131f] border border-slate-800/90 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-300">
                        <Target className="w-3.5 h-3.5 text-emerald-400" />
                        {myPos ? 'แผนจากราคาทุนที่บันทึก' : 'แผนถือ Spot Buy-Only'}
                      </span>
                      <span className="font-mono-numbers text-emerald-400/90 font-medium">
                        Single TP +{tradePlan.tpPct.toFixed(1)}%
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs font-mono-numbers">
                      <div className="p-2.5 rounded-md bg-[#111827] border border-slate-800/80">
                        <div className="text-[10px] text-slate-400">
                          {myPos ? 'ราคาทุนที่ซื้อ (THB)' : 'จุดเข้าซื้อ (Entry)'}
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-white">
                          {displayEntryThb.toFixed(2)}{' '}
                          <span className="text-[10px] font-normal text-slate-400">บ.</span>
                        </div>
                        {!myPos && (
                          <div className="text-[10px] text-slate-500">${tradePlan.entryUsd.toFixed(2)}</div>
                        )}
                      </div>

                      <div className="p-2.5 rounded-md bg-[#111827] border border-emerald-500/35">
                        <div className="text-[10px] text-emerald-400">
                          เป้าหมาย TP (+{tradePlan.tpPct.toFixed(0)}%)
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-emerald-400">
                          {displayTpThb.toFixed(2)}{' '}
                          <span className="text-[10px] font-normal text-emerald-300/80">บ.</span>
                        </div>
                        {!myPos && (
                          <div className="text-[10px] text-slate-500">${tradePlan.tpUsd.toFixed(2)}</div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* My Position Tracker: Cost Basis Input (THB) + Save/Clear + P/L Progress Bar */}
                  <div className="p-3 rounded-lg bg-[#0d131f] border border-slate-800/90 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <label
                        htmlFor={`cost-${stock.symbol}`}
                        className="inline-flex items-center gap-1.5 font-medium text-slate-300"
                      >
                        <Wallet className="w-3.5 h-3.5 text-sky-400" />
                        <span>ราคาทุนที่ซื้อ (THB)</span>
                      </label>
                      {myPos && (
                        <span className="font-mono-numbers text-[11px] text-sky-300 font-medium">
                          บันทึกแล้ว {myPos.costBasisThb.toFixed(2)} บ.
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        id={`cost-${stock.symbol}`}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0.01"
                        placeholder={stock.ok ? `เช่น ${stock.drPriceThb.toFixed(2)}` : 'ราคาทุน (บ.)'}
                        value={draftVal}
                        onChange={e =>
                          setDraftCosts(prev => ({ ...prev, [stock.symbol]: e.target.value }))
                        }
                        onKeyDown={e => {
                          if (e.key === 'Enter' && canSaveDraft) {
                            e.preventDefault();
                            handleSaveInput(stock.symbol);
                          }
                        }}
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-sky-400 rounded-md text-white placeholder:text-slate-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!canSaveDraft}
                        onClick={() => handleSaveInput(stock.symbol)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>บันทึก</span>
                      </button>
                      {(savedCost !== undefined || draftVal !== '') && (
                        <button
                          type="button"
                          onClick={() => handleClearInput(stock.symbol)}
                          title="ล้างราคาทุน"
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-300 hover:text-rose-300 bg-[#0b0f17] hover:bg-rose-500/10 border border-slate-700 hover:border-rose-500/40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>ล้าง</span>
                        </button>
                      )}
                    </div>

                    {myPos && (
                      <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs font-mono-numbers">
                          <span
                            className={`font-bold ${
                              isPnlPositive ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            P/L {isPnlPositive ? '+' : ''}
                            {myPos.pnlPct.toFixed(2)}%
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              myPos.tpReached ? 'text-amber-300' : 'text-slate-400'
                            }`}
                          >
                            {myPos.tpReached
                              ? `🎯 ถึงเป้า TP (+${myPos.tpPct.toFixed(0)}%) แล้ว!`
                              : `เหลืออีก +${myPos.distanceToTpPct.toFixed(2)}% ถึง TP`}
                          </span>
                        </div>

                        <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              myPos.tpReached
                                ? 'bg-amber-400'
                                : isPnlPositive
                                ? 'bg-emerald-400'
                                : 'bg-rose-500'
                            }`}
                            style={{
                              width: `${
                                isPnlPositive
                                  ? Math.max(4, myPos.progressPct)
                                  : Math.min(100, Math.max(6, Math.abs(myPos.pnlPct) * 2))
                              }%`
                            }}
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 font-mono-numbers">
                          <span>ความคืบหน้าสู่เป้า TP (+{myPos.tpPct.toFixed(0)}%)</span>
                          <span>{myPos.progressPct.toFixed(0)}%</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Footer: Signal Reason */}
                  <div className="pt-0.5 flex items-start gap-1.5 text-[11px] text-slate-400">
                    {stock.status === 'BUY' || stock.status === 'TP_HIT' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <span className="leading-snug line-clamp-2">{stock.eventMessage}</span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Row 3: DR80 Telegram Test & Signal Event Log */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-white">
              ประวัติการแจ้งเตือน DR80 Scanner ({logs.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              บันทึกเฉพาะสัญญาณ Top 1 Pick (BUY), เป้าหมายทำกำไร TP (+25%) และรายงานทดสอบ (แนบสถานะพอร์ตที่บันทึกไว้)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSendingTelegram || stocks.length === 0}
              onClick={onTestDr80Telegram}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>ทดสอบส่งรายงาน DR80 (Telegram)</span>
            </button>
            {logs.length > 0 && (
              <button
                type="button"
                onClick={onClearLogs}
                className="inline-flex items-center gap-1 px-3 py-2 min-h-[40px] text-xs font-medium text-slate-400 hover:text-rose-300 bg-[#0b0f17] border border-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ล้างประวัติ</span>
              </button>
            )}
          </div>
        </div>

        {logs.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-xs text-slate-400">ยังไม่มีประวัติแจ้งเตือน DR80 Scanner</p>
            <p className="text-[11px] text-slate-500 mt-1">
              โหมดเงียบอัตโนมัติ: คัดส่งเข้า Telegram เฉพาะหุ้น Top 1 Pick ที่ผ่านเกณฑ์ BUY ตัวเดียว หรือเมื่อราคาชนเป้า TP (+25%) เท่านั้น
            </p>
          </div>
        ) : (
          <div className="mt-3.5 grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[300px] overflow-y-auto pr-1">
            {logs.slice(0, 20).map(log => {
              const meta = getLogEventLabel(log.event);
              return (
                <div
                  key={log.id}
                  className="p-3 rounded-lg bg-[#0d131f] border border-slate-800/90 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-bold ${meta.color}`}>
                      {log.symbol} · {meta.label}
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono-numbers">
                      {log.thailandTime}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-200 font-mono-numbers">
                    <span>
                      {log.drPriceThb > 0 ? `${log.drPriceThb.toFixed(2)} บ.` : '--'} ·{' '}
                      {log.parentPriceUsd > 0 ? `$${log.parentPriceUsd.toFixed(2)}` : '--'}
                    </span>
                    {log.event === 'TP_HIT' && (
                      <span className="text-emerald-400">+{log.pnlPct.toFixed(2)}%</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-1">{log.message}</p>
                  <div className="text-[11px] text-slate-500 truncate">
                    {log.telegramSent ? 'ส่ง Telegram สำเร็จ' : log.telegramStatus}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
