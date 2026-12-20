import express from 'express';
import dotenv from 'dotenv';
import type { Candle, MeGoldSettings, UsdThbQuote, XauSpotQuote } from './src/types/trading.js';
import {
  DEFAULT_MEGOLD_SETTINGS,
  evaluateMeGold1H,
  formatTelegramMorningReport,
  formatTelegramSignalMessage
} from './src/utils/meGoldEngine.js';

dotenv.config();

const notificationLogs: Array<{
  id: string;
  timestamp: string;
  message: string;
  success: boolean;
  target: string;
}> = [];

// Warm-instance server cron state (4h signal cooldown + 1x/day morning report)
const cronState = {
  lastSignalAlertAt: 0,
  lastSignalDirection: '' as '' | 'BUY' | 'SELL',
  lastMorningReportDate: ''
};

// Cached USD/THB exchange rate (refreshed every 60s)
let cachedUsdThb: UsdThbQuote = {
  rate: 34.25,
  source: 'Cached Reference Rate',
  updatedAt: 0
};

function getEnvTelegramCredentials() {
  const rawToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const rawChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  const envBotToken = rawToken && rawToken !== 'MY_TELEGRAM_BOT_TOKEN' ? rawToken : '';
  const envChatId = rawChatId && rawChatId !== 'MY_TELEGRAM_CHAT_ID' ? rawChatId : '';
  return { envBotToken, envChatId };
}

function isValidTelegramTokenFormat(token: string): boolean {
  return /^[0-9]{5,15}:[A-Za-z0-9_-]{20,80}$/.test(token);
}

function isValidChatIdFormat(chatId: string): boolean {
  return /^-?[0-9]{4,20}$/.test(chatId) || /^@[A-Za-z0-9_]{5,32}$/.test(chatId);
}

async function dispatchTelegramSend(params: {
  botToken?: string;
  chatId?: string;
  message: string;
  parseMode?: string;
}) {
  const { envBotToken, envChatId } = getEnvTelegramCredentials();
  const uiToken = typeof params.botToken === 'string' ? params.botToken.trim() : '';
  const uiChatId = typeof params.chatId === 'string' ? params.chatId.trim() : '';

  const activeToken = uiToken || envBotToken;
  const activeChatId = uiChatId || envChatId;
  const usedSource = uiToken && uiChatId
    ? 'ui_override'
    : envBotToken && envChatId
    ? 'env_secrets'
    : 'unconfigured';

  if (!activeToken || !activeChatId) {
    return {
      status: 400,
      body: {
        success: false,
        mode: 'unconfigured',
        usedSource,
        error:
          'กรุณากรอก Telegram Bot Token และ Chat ID ในหน้าต่างตั้งค่า หรือกำหนดไว้ใน Environment Secrets'
      }
    };
  }

  if (!isValidTelegramTokenFormat(activeToken)) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'รูปแบบ Telegram Bot Token ไม่ถูกต้อง'
      }
    };
  }

  if (!isValidChatIdFormat(activeChatId)) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'รูปแบบ Telegram Chat ID ไม่ถูกต้อง'
      }
    };
  }

  const safeParseMode = params.parseMode === 'Markdown' ? 'Markdown' : 'HTML';
  const safeMessage = String(params.message || '').slice(0, 4000);

  const response = await fetch(
    `https://api.telegram.org/bot${encodeURIComponent(activeToken)}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: activeChatId,
        text: safeMessage,
        parse_mode: safeParseMode,
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(7000)
    }
  );

  const data = await response.json().catch(() => ({}));
  const isSuccess = Boolean(response.ok && data?.ok);

  const logEntry = {
    id: 'tg_msg_' + Date.now(),
    timestamp: new Date().toISOString(),
    message: safeMessage,
    success: isSuccess,
    target: isSuccess
      ? `Telegram (${usedSource === 'env_secrets' ? 'Env Secrets' : 'Settings'}) -> ${activeChatId}`
      : `Telegram Error: ${data?.description || response.statusText}`
  };
  notificationLogs.unshift(logEntry);
  if (notificationLogs.length > 50) notificationLogs.pop();

  if (!isSuccess) {
    return {
      status: response.status || 400,
      body: {
        success: false,
        error: data?.description || `Telegram API Error (HTTP ${response.status})`
      }
    };
  }

  return {
    status: 200,
    body: {
      success: true,
      mode: 'live',
      usedSource,
      message: 'ส่งข้อความเข้ากลุ่ม Telegram เรียบร้อยแล้ว'
    }
  };
}

// Fetch live USD/THB exchange rate with multi-provider fallbacks
async function fetchUsdThbRate(): Promise<UsdThbQuote> {
  const now = Date.now();
  if (cachedUsdThb.updatedAt > 0 && now - cachedUsdThb.updatedAt < 55_000) {
    return cachedUsdThb;
  }

  // 1. Primary: Yahoo Finance THB=X
  try {
    const res = await fetch(
      'https://query1.finance.yahoo.com/v8/finance/chart/THB=X?interval=5m&range=1d',
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500)
      }
    );
    if (res.ok) {
      const data = await res.json();
      const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof price === 'number' && price > 20 && price < 60) {
        cachedUsdThb = {
          rate: Number(price.toFixed(4)),
          source: 'Yahoo Finance FX (USD/THB)',
          updatedAt: now
        };
        return cachedUsdThb;
      }
    }
  } catch {
    // Fallback below
  }

  // 2. Fallback: Open Exchange Rate API
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(4500)
    });
    if (res.ok) {
      const data = await res.json();
      const rate = data?.rates?.THB;
      if (typeof rate === 'number' && rate > 20 && rate < 60) {
        cachedUsdThb = {
          rate: Number(rate.toFixed(4)),
          source: 'Open ER-API (USD/THB)',
          updatedAt: now
        };
        return cachedUsdThb;
      }
    }
  } catch {
    // Fallback below
  }

  // 3. Fallback: Frankfurter ECB Rate
  try {
    const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=THB', {
      signal: AbortSignal.timeout(4500)
    });
    if (res.ok) {
      const data = await res.json();
      const rate = data?.rates?.THB;
      if (typeof rate === 'number' && rate > 20 && rate < 60) {
        cachedUsdThb = {
          rate: Number(rate.toFixed(4)),
          source: 'Frankfurter ECB (USD/THB)',
          updatedAt: now
        };
        return cachedUsdThb;
      }
    }
  } catch {
    // Keep last known cached rate
  }

  return cachedUsdThb;
}

// Fetch live XAU/USD spot quote (Swissquote -> Binance PAXG -> Yahoo GC=F)
async function fetchLiveSpotQuote(): Promise<XauSpotQuote> {
  try {
    const res = await fetch(
      'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD',
      { signal: AbortSignal.timeout(4000) }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        for (const serverEntry of data) {
          const profiles = serverEntry?.spreadProfilePrices;
          if (Array.isArray(profiles) && profiles.length > 0) {
            const elite =
              profiles.find((p: { spreadProfile?: string }) => p.spreadProfile === 'elite') ||
              profiles.find((p: { spreadProfile?: string }) => p.spreadProfile === 'prime') ||
              profiles[0];
            if (elite && typeof elite.bid === 'number' && typeof elite.ask === 'number') {
              const bid = Number(elite.bid.toFixed(2));
              const ask = Number(elite.ask.toFixed(2));
              return {
                bid,
                ask,
                price: bid,
                change1h: 0,
                change1hPct: 0,
                source: 'Swissquote Live Spot XAU/USD',
                timestamp: serverEntry.ts || Date.now()
              };
            }
          }
        }
      }
    }
  } catch {
    // Fallback below
  }

  try {
    const res = await fetch('https://api.binance.com/api/v3/ticker/bookTicker?symbol=PAXGUSDT', {
      signal: AbortSignal.timeout(4000)
    });
    if (res.ok) {
      const d = await res.json();
      const bid = Number(parseFloat(d.bidPrice).toFixed(2));
      const ask = Number(parseFloat(d.askPrice).toFixed(2));
      return {
        bid,
        ask,
        price: bid,
        change1h: 0,
        change1hPct: 0,
        source: 'Binance Gold Spot (PAXG/USDT)',
        timestamp: Date.now()
      };
    }
  } catch {
    // Fallback below
  }

  const yRes = await fetch(
    'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1h&range=5d',
    {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4500)
    }
  );
  if (yRes.ok) {
    const yData = await yRes.json();
    const meta = yData?.chart?.result?.[0]?.meta;
    if (typeof meta?.regularMarketPrice === 'number') {
      const bid = Number(meta.regularMarketPrice.toFixed(2));
      return {
        bid,
        ask: Number((bid + 0.3).toFixed(2)),
        price: bid,
        change1h: 0,
        change1hPct: 0,
        source: 'COMEX Gold Futures (GC=F)',
        timestamp: Date.now()
      };
    }
  }

  throw new Error('ไม่สามารถดึงราคา XAUUSD แบบ Real-time ได้ในขณะนี้');
}

// Fetch >= 250 1H candles (target 300 bars) aligned to live XAUUSD spot
async function fetchXauUsd1HData(): Promise<{
  quote: XauSpotQuote;
  candles: Candle[];
}> {
  const [quote, klineRes] = await Promise.all([
    fetchLiveSpotQuote(),
    fetch('https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=1h&limit=300', {
      signal: AbortSignal.timeout(5500)
    }).catch(() => null)
  ]);

  let candles: Candle[] = [];

  if (klineRes && klineRes.ok) {
    const rawKlines = await klineRes.json();
    if (Array.isArray(rawKlines) && rawKlines.length >= 250) {
      const lastRawClose = parseFloat(rawKlines[rawKlines.length - 1][4]);
      const basisDelta = quote.bid - lastRawClose;

      candles = rawKlines.map((k: Array<string | number>, idx: number) => {
        const open = Number((parseFloat(String(k[1])) + basisDelta).toFixed(2));
        const high = Number((parseFloat(String(k[2])) + basisDelta).toFixed(2));
        const low = Number((parseFloat(String(k[3])) + basisDelta).toFixed(2));
        const close =
          idx === rawKlines.length - 1
            ? quote.bid
            : Number((parseFloat(String(k[4])) + basisDelta).toFixed(2));
        return {
          time: Number(k[0]),
          open,
          high: Math.max(high, close, open),
          low: Math.min(low, close, open),
          close,
          volume: Math.round(parseFloat(String(k[5])) * 100) || 50
        };
      });
    }
  }

  // Fallback: Yahoo Finance GC=F 1H over 1 month (~350-500 1H bars)
  if (candles.length < 250) {
    const yRes = await fetch(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1h&range=1mo',
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(5500)
      }
    );
    if (yRes.ok) {
      const yData = await yRes.json();
      const result = yData?.chart?.result?.[0];
      const timestamps: number[] = result?.timestamp || [];
      const q = result?.indicators?.quote?.[0] || {};
      const rawList: Candle[] = [];
      for (let i = 0; i < timestamps.length; i++) {
        if (q.open?.[i] != null && q.close?.[i] != null) {
          rawList.push({
            time: timestamps[i] * 1000,
            open: q.open[i],
            high: q.high[i] ?? q.close[i],
            low: q.low[i] ?? q.close[i],
            close: q.close[i],
            volume: q.volume?.[i] || 50
          });
        }
      }
      if (rawList.length > 0) {
        const basisDelta = quote.bid - rawList[rawList.length - 1].close;
        candles = rawList.slice(-300).map((c, idx, arr) => {
          const open = Number((c.open + basisDelta).toFixed(2));
          const high = Number((c.high + basisDelta).toFixed(2));
          const low = Number((c.low + basisDelta).toFixed(2));
          const close = idx === arr.length - 1 ? quote.bid : Number((c.close + basisDelta).toFixed(2));
          return {
            time: c.time,
            open,
            high: Math.max(high, close, open),
            low: Math.min(low, close, open),
            close,
            volume: c.volume
          };
        });
      }
    }
  }

  if (candles.length >= 2) {
    const prevClose = candles[candles.length - 2].close;
    const diff = Number((quote.bid - prevClose).toFixed(2));
    const pct = prevClose > 0 ? Number(((diff / prevClose) * 100).toFixed(2)) : 0;
    quote.change1h = diff;
    quote.change1hPct = pct;
  }

  return { quote, candles };
}

function parseCronSettings(query: Record<string, unknown>): MeGoldSettings {
  const multRaw = Number(query.multiplier);
  const multiplier = Number.isFinite(multRaw) && multRaw > 0.1 && multRaw < 2 ? multRaw : 0.4742;
  const cdRaw = Number(query.cooldownHours);
  const cooldownHours = Number.isFinite(cdRaw) && cdRaw >= 0 && cdRaw <= 24 ? cdRaw : 4;

  return {
    ...DEFAULT_MEGOLD_SETTINGS,
    multiplier,
    cooldownHours
  };
}

export function createApiApp(): express.Express {
  const app = express();

  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: true, limit: '64kb' }));

  // API: Telegram Env Status
  app.get('/api/telegram/status', (_req, res) => {
    const { envBotToken, envChatId } = getEnvTelegramCredentials();
    const maskedChatId = envChatId
      ? envChatId.length > 7
        ? `${envChatId.slice(0, 4)}••••${envChatId.slice(-3)}`
        : `${envChatId.slice(0, 2)}••••`
      : '';
    return res.json({
      hasEnvBotToken: Boolean(envBotToken),
      hasEnvChatId: Boolean(envChatId),
      configuredViaEnv: Boolean(envBotToken && envChatId),
      maskedChatId
    });
  });

  // API: Auto-detect Telegram Groups from Bot getUpdates
  app.post('/api/telegram/get-groups', async (req, res) => {
    try {
      const { envBotToken } = getEnvTelegramCredentials();
      const reqToken = typeof req.body?.botToken === 'string' ? req.body.botToken.trim() : '';
      const activeToken = reqToken || envBotToken;

      if (!activeToken || !isValidTelegramTokenFormat(activeToken)) {
        return res.status(400).json({
          success: false,
          error: 'กรุณาระบุ Telegram Bot Token ที่ถูกต้องก่อนค้นหากลุ่ม'
        });
      }

      const tgRes = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(activeToken)}/getUpdates?limit=50`,
        { signal: AbortSignal.timeout(6000) }
      );
      const tgData = await tgRes.json().catch(() => ({}));

      if (!tgRes.ok || !tgData.ok) {
        return res.status(tgRes.status || 400).json({
          success: false,
          error: tgData.description || 'ไม่สามารถดึงข้อมูลจาก Telegram Bot API ได้'
        });
      }

      const chatsMap = new Map<string, { id: string; title: string; type: string }>();
      const updates = Array.isArray(tgData.result) ? tgData.result : [];
      for (const upd of updates) {
        const chat =
          upd?.message?.chat ||
          upd?.channel_post?.chat ||
          upd?.my_chat_member?.chat ||
          upd?.edited_message?.chat;
        if (chat && chat.id != null) {
          const idStr = String(chat.id);
          chatsMap.set(idStr, {
            id: idStr,
            title:
              chat.title ||
              chat.username ||
              [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
              `Chat ${idStr}`,
            type: chat.type || 'group'
          });
        }
      }

      return res.json({
        success: true,
        groups: Array.from(chatsMap.values())
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'เชื่อมต่อ Telegram API ไม่สำเร็จ';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Send Message to Telegram
  app.post('/api/telegram/send', async (req, res) => {
    try {
      const { botToken, chatId, message, parseMode = 'HTML' } = req.body || {};
      if (typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุข้อความที่ต้องการส่ง' });
      }
      const result = await dispatchTelegramSend({ botToken, chatId, message, parseMode });
      return res.status(result.status).json(result.body);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'ไม่สามารถเชื่อมต่อ Telegram API ได้';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Unified ME GOLD 96.5% 1H Market Data (XAUUSD 1H >= 250 bars + USD/THB)
  app.get('/api/market/megold', async (_req, res) => {
    try {
      const [market, usdThb] = await Promise.all([fetchXauUsd1HData(), fetchUsdThbRate()]);
      return res.json({
        success: true,
        timeframe: '1H',
        barsCount: market.candles.length,
        quote: market.quote,
        usdThb,
        candles: market.candles,
        fetchedAt: new Date().toISOString()
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'ดึงข้อมูลราคาตลาดไม่สำเร็จ';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: 24/7 Server-Side Cron Scanner for ME GOLD 96.5% (1H) + Morning Summary + 4H Cooldown
  app.all('/api/cron/scan', async (req, res) => {
    try {
      const configuredCronSecret = (process.env.CRON_SECRET || '').trim();
      if (configuredCronSecret) {
        const providedSecret = String(
          req.query.secret ||
            req.headers['x-cron-secret'] ||
            (req.headers.authorization?.startsWith('Bearer ')
              ? req.headers.authorization.slice(7)
              : '') ||
            ''
        ).trim();
        if (providedSecret !== configuredCronSecret) {
          return res.status(401).json({
            success: false,
            error: 'Unauthorized cron request: invalid secret'
          });
        }
      }

      const settings = parseCronSettings(req.query as Record<string, unknown>);
      const notifyMode = String(req.query.notify || 'telegram').toLowerCase();
      const forceType = String(req.query.force || '').toUpperCase();

      const [market, usdThb] = await Promise.all([fetchXauUsd1HData(), fetchUsdThbRate()]);
      const evaluation = evaluateMeGold1H({
        candles: market.candles,
        xauUsdPrice: market.quote.bid,
        usdThbRate: usdThb.rate,
        settings,
        lastSignalAlertAt: cronState.lastSignalAlertAt
      });

      const { envBotToken, envChatId } = getEnvTelegramCredentials();
      const canNotifyTelegram = notifyMode !== 'none' && Boolean(envBotToken && envChatId);

      let morningReportResult: Record<string, unknown> = { skipped: true };
      let signalResult: Record<string, unknown> = { skipped: true };
      let status = 'SCANNING_1H';

      // 1. Morning Summary Report once per day during 09:30 - 09:45 UTC+7
      const shouldSendMorning =
        (evaluation.isMorningReportWindow &&
          cronState.lastMorningReportDate !== evaluation.thailandDateKey) ||
        forceType === 'MORNING';

      if (shouldSendMorning && evaluation.ready) {
        if (canNotifyTelegram) {
          const msg = formatTelegramMorningReport({ evaluation, settings });
          const tgRes = await dispatchTelegramSend({ message: msg, parseMode: 'HTML' });
          morningReportResult = tgRes.body;
          if (tgRes.body.success) {
            cronState.lastMorningReportDate = evaluation.thailandDateKey;
            status = 'MORNING_REPORT_SENT';
          }
        } else {
          morningReportResult = {
            skipped: true,
            reason: 'Telegram env credentials not configured'
          };
        }
      }

      // 2. 4-Layer Filter Signal Dispatch (with 4H Cooldown)
      const effectiveSignal =
        forceType === 'BUY' || forceType === 'SELL' ? forceType : evaluation.signal;

      if (effectiveSignal !== 'NONE' && evaluation.ready) {
        if (canNotifyTelegram) {
          const msg = formatTelegramSignalMessage({
            direction: effectiveSignal,
            evaluation,
            settings,
            isManualTest: forceType === 'BUY' || forceType === 'SELL'
          });
          const tgRes = await dispatchTelegramSend({ message: msg, parseMode: 'HTML' });
          signalResult = tgRes.body;
          if (tgRes.body.success && forceType !== 'BUY' && forceType !== 'SELL') {
            cronState.lastSignalAlertAt = Date.now();
            cronState.lastSignalDirection = effectiveSignal;
          }
        }
        status = `SIGNAL_${effectiveSignal}`;
      }

      return res.status(200).json({
        success: true,
        status,
        strategy: 'ME_GOLD_965_1H_SCANNER',
        timeframe: '1H',
        barsCount: evaluation.barsCount,
        thailandTime: `${evaluation.thailandDateKey} ${evaluation.thailandTimeText} UTC+7`,
        prices: {
          thaiGoldBaht: evaluation.thaiGoldPrice,
          xauUsd: evaluation.xauUsdPrice,
          usdThb: evaluation.usdThbRate,
          multiplier: settings.multiplier
        },
        indicators: {
          ema50: evaluation.ema50,
          ema200: evaluation.ema200,
          rsiPrev: evaluation.rsiPrev,
          rsiCurr: evaluation.rsiCurr,
          bbUpper: evaluation.bbUpper,
          bbMiddle: evaluation.bbMiddle,
          bbLower: evaluation.bbLower
        },
        filters: {
          primeTime: evaluation.filters.primeTime.passed,
          majorTrend: evaluation.filters.majorTrend.passed,
          rsiHook: evaluation.filters.rsiHook.passed,
          bbCooldown: evaluation.filters.bbCooldown.passed
        },
        signal: evaluation.signal,
        dispatch: {
          morningReport: morningReportResult,
          signal: signalResult
        },
        checkedAt: new Date().toISOString()
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Cron scan failed';
      return res.status(502).json({ success: false, error: msg });
    }
  });

  // API: Notification Log History
  app.get('/api/telegram/history', (_req, res) => {
    return res.json({ notifications: notificationLogs });
  });

  // API: Health Check
  app.get('/api/health', (_req, res) => {
    return res.json({
      status: 'online',
      strategy: 'ME GOLD 96.5% 1H Signal Scanner',
      instrument: 'XAUUSD + USD/THB -> Thai Gold 96.5%',
      notifications: 'Telegram Only',
      time: new Date().toISOString()
    });
  });

  return app;
}
