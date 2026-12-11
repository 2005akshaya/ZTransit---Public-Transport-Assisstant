import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { getHealthHandler } from './health.controller.js';

export const healthRouter = Router();

healthRouter.get('/', asyncHandler(getHealthHandler));
