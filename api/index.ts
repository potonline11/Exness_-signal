import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../serverApp.js';

let appInstance: ReturnType<typeof createApiApp> | null = null;
let initError: string | null = null;

try {
  appInstance = createApiApp();
} catch (error: unknown) {
  initError =
    error instanceof Error ? `${error.name}: ${error.message}` : 'Failed to initialize API server';
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (!appInstance || initError) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.end(
      JSON.stringify({
        success: false,
        status: 'API_INIT_ERROR',
        error: initError || 'API application failed to initialize',
        checkedAt: new Date().toISOString()
      })
    );
    return;
  }

  try {
    return appInstance(req as never, res as never);
  } catch (error: unknown) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.end(
        JSON.stringify({
          success: false,
          status: 'UNCAUGHT_SERVERLESS_ERROR',
          error: error instanceof Error ? `${error.name}: ${error.message}` : 'Unexpected API error',
          checkedAt: new Date().toISOString()
        })
      );
    }
  }
}
