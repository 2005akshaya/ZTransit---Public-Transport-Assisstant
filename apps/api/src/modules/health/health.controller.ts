import type { Request, Response } from 'express';
import { getHealthStatus } from './health.service.js';

export async function getHealthHandler(req: Request, res: Response): Promise<void> {
  const health = await getHealthStatus();
  const statusCode = health.database.connected ? 200 : 503;
  res.status(statusCode).json({
    meta: { request_id: req.requestId ?? 'unknown' },
    data: health,
  });
}
