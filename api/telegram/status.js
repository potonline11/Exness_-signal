import { getEnvTelegramCredentials } from '../cron/scan.js';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  if (req.method === 'HEAD') {
    return res.status(200).end();
  }

  const { envBotToken, envChatId } = getEnvTelegramCredentials();
  const maskedChatId = envChatId
    ? envChatId.length > 7
      ? `${envChatId.slice(0, 4)}••••${envChatId.slice(-3)}`
      : `${envChatId.slice(0, 2)}••••`
    : '';

  return res.status(200).json({
    hasEnvBotToken: Boolean(envBotToken),
    hasEnvChatId: Boolean(envChatId),
    configuredViaEnv: Boolean(envBotToken && envChatId),
    maskedChatId
  });
}
