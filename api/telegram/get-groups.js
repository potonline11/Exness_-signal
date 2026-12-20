import {
  getEnvTelegramCredentials,
  getMergedRequestParams,
  isValidTelegramTokenFormat,
  sanitizeErrorMessage
} from '../cron/scan.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const { envBotToken } = getEnvTelegramCredentials();
    const params = getMergedRequestParams(req);
    const reqToken = typeof params.botToken === 'string' ? params.botToken.trim() : '';
    const activeToken = reqToken || envBotToken;

    if (!activeToken || !isValidTelegramTokenFormat(activeToken)) {
      return res.status(400).json({
        success: false,
        error: 'กรุณาระบุ Telegram Bot Token ที่ถูกต้องก่อนค้นหากลุ่ม'
      });
    }

    let tgRes;
    try {
      tgRes = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(activeToken)}/getUpdates?limit=50`,
        { signal: AbortSignal.timeout(6000) }
      );
    } catch (err) {
      return res.status(502).json({
        success: false,
        error: `เชื่อมต่อ Telegram API ไม่สำเร็จ: ${sanitizeErrorMessage(err, 'Network timeout')}`
      });
    }

    const tgData = await tgRes.json().catch(() => ({}));
    if (!tgRes.ok || !tgData.ok) {
      return res.status(tgRes.status || 400).json({
        success: false,
        error: tgData.description || 'ไม่สามารถดึงข้อมูลจาก Telegram Bot API ได้'
      });
    }

    const chatsMap = new Map();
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

    return res.status(200).json({
      success: true,
      groups: Array.from(chatsMap.values())
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      error: sanitizeErrorMessage(error, 'เชื่อมต่อ Telegram API ไม่สำเร็จ')
    });
  }
}
