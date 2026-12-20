import {
  dispatchTelegramSend,
  getMergedRequestParams,
  sanitizeErrorMessage
} from '../cron/scan.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const params = getMergedRequestParams(req);
    const botToken = typeof params.botToken === 'string' ? params.botToken : undefined;
    const chatId = typeof params.chatId === 'string' ? params.chatId : undefined;
    const message = typeof params.message === 'string' ? params.message : '';
    const parseMode = typeof params.parseMode === 'string' ? params.parseMode : 'HTML';

    if (!message.trim()) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุข้อความที่ต้องการส่ง' });
    }

    const result = await dispatchTelegramSend({ botToken, chatId, message, parseMode });
    return res.status(result.status).json(result.body);
  } catch (error) {
    return res.status(502).json({
      success: false,
      error: sanitizeErrorMessage(error, 'ไม่สามารถเชื่อมต่อ Telegram API ได้')
    });
  }
}
