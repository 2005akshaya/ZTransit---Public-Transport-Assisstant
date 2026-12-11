import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { getHealthHandler, getLivenessHandler, getReadinessHandler } from './health.controller.js';

export const healthRouter = Router();

healthRouter.get('/', asyncHandler(getHealthHandler));
healthRouter.get('/live', asyncHandler(getLivenessHandler));
healthRouter.get('/ready', asyncHandler(getReadinessHandler));
