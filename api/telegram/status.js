import { getEnvTelegramCredentials } from '../cron/scan.js';

function maskChatId(chatId) {
  if (!chatId) return '';
  return chatId.length > 7
    ? `${chatId.slice(0, 4)}••••${chatId.slice(-3)}`
    : `${chatId.slice(0, 2)}••••`;
}

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  if (req.method === 'HEAD') {
    return res.status(200).end();
  }

  const { envBotToken, envChatId } = getEnvTelegramCredentials();
  const rawDrChatId = String(process.env.TELEGRAM_CHAT_ID_DR || '').trim();
  const envChatIdDr = rawDrChatId && rawDrChatId !== 'MY_TELEGRAM_CHAT_ID_DR' ? rawDrChatId : '';

  return res.status(200).json({
    hasEnvBotToken: Boolean(envBotToken),
    hasEnvChatId: Boolean(envChatId),
    configuredViaEnv: Boolean(envBotToken && envChatId),
    maskedChatId: maskChatId(envChatId),
    hasEnvChatIdDr: Boolean(envChatIdDr),
    configuredDrViaEnv: Boolean(envBotToken && envChatIdDr),
    maskedChatIdDr: maskChatId(envChatIdDr)
  });
}
