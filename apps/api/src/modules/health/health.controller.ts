import type { Request, Response } from 'express';
import { getHealthStatus, getReadinessStatus } from './health.service.js';

export async function getHealthHandler(req: Request, res: Response): Promise<void> {
  const health = await getHealthStatus();
  const statusCode = health.database.connected ? 200 : 503;
  res.status(statusCode).json({
    meta: { request_id: req.requestId ?? 'unknown' },
    data: health,
  });
}

export async function getLivenessHandler(req: Request, res: Response): Promise<void> {
  res.status(200).json({
    meta: { request_id: req.requestId ?? 'unknown' },
    data: {
      status: 'alive',
      uptime_seconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
}

export async function getReadinessHandler(req: Request, res: Response): Promise<void> {
  const readiness = await getReadinessStatus();
  const statusCode = readiness.database.connected ? 200 : 503;
  res.status(statusCode).json({
    meta: { request_id: req.requestId ?? 'unknown' },
    data: readiness,
  });
}
