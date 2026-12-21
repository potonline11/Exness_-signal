import express from 'express';
import dotenv from 'dotenv';
import cronScanHandler, { sanitizeErrorMessage } from './api/cron/scan.js';
import scanHandler from './api/scan.js';
import cronLunaHandler from './api/cron/luna.js';
import standaloneCronLunaHandler from './api/cron-luna.js';
import cronDrHandler from './api/cron-dr.js';
import meGoldMarketHandler from './api/market/megold.js';
import bitkubLunaMarketHandler from './api/market/bitkub-luna.js';
import telegramStatusHandler from './api/telegram/status.js';
import telegramSendHandler from './api/telegram/send.js';
import telegramGetGroupsHandler from './api/telegram/get-groups.js';
import telegramHistoryHandler from './api/telegram/history.js';
import healthHandler from './api/health.js';

dotenv.config();

type ServerlessHandler = (req: express.Request, res: express.Response) => unknown | Promise<unknown>;

function wrapHandler(fn: ServerlessHandler): express.RequestHandler {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error: unknown) {
      if (!res.headersSent) {
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.status(502).json({
          success: false,
          status: 'UNEXPECTED_API_ERROR',
          endpoint: req.path,
          method: req.method,
          error: sanitizeErrorMessage(error, 'เกิดข้อผิดพลาดภายใน API'),
          checkedAt: new Date().toISOString()
        });
      }
    }
  };
}

export function createApiApp(): express.Express {
  const app = express();

  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: true, limit: '64kb' }));

  // Mount the exact same pure-JS ESM Vercel Serverless Functions for local dev/preview parity
  app.all('/api/cron/scan', wrapHandler(cronScanHandler));
  app.all('/api/scan', wrapHandler(scanHandler));
  app.all('/api/cron/luna', wrapHandler(cronLunaHandler));
  app.all('/api/cron-luna', wrapHandler(standaloneCronLunaHandler));
  app.all('/api/cron-dr', wrapHandler(cronDrHandler));
  app.all('/api/market/megold', wrapHandler(meGoldMarketHandler));
  app.all('/api/market/bitkub-luna', wrapHandler(bitkubLunaMarketHandler));
  app.all('/api/telegram/status', wrapHandler(telegramStatusHandler));
  app.all('/api/telegram/send', wrapHandler(telegramSendHandler));
  app.all('/api/telegram/get-groups', wrapHandler(telegramGetGroupsHandler));
  app.all('/api/telegram/history', wrapHandler(telegramHistoryHandler));
  app.all('/api/health', wrapHandler(healthHandler));

  // Global JSON Error Handler (prevents blank/HTML 500 on malformed POST JSON or uncaught middleware errors)
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const errObj = err as { status?: number; statusCode?: number; type?: string };
      const isBadJson = errObj?.type === 'entity.parse.failed' || errObj?.status === 400;
      const statusCode = isBadJson
        ? 400
        : typeof errObj?.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode < 600
        ? errObj.statusCode
        : 500;

      if (!res.headersSent) {
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        return res.status(statusCode).json({
          success: false,
          status: isBadJson ? 'INVALID_JSON_BODY' : 'SERVER_ERROR',
          endpoint: req.path,
          method: req.method,
          error: isBadJson
            ? 'รูปแบบ JSON ใน Request Body ไม่ถูกต้อง'
            : sanitizeErrorMessage(err, 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์'),
          checkedAt: new Date().toISOString()
        });
      }
    }
  );

  return app;
}
