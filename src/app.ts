import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import dieOptionRoutes from './routes/dieOptions.js';
import dieRoutes from './routes/dies.js';
import healthRoutes from './routes/health.js';
import machineRoutes from './routes/machines.js';
import productionLogRoutes from './routes/productionLogs.js';
import reportRoutes from './routes/reports.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // On Vercel every request arrives through its proxy; trust it so req.ip (used by the login rate limiter) is the
  // real client address rather than the proxy's.
  if (process.env.VERCEL) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',') }));
  app.use(express.json({ limit: '100kb' }));
  // Private data: tell proxies and clients never to store API responses.
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/', (_req, res) => {
    res.json({ service: 'dpr-api', status: 'ok' });
  });
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/machines', machineRoutes);
  app.use('/api/die-options', dieOptionRoutes);
  app.use('/api/dies', dieRoutes);
  app.use('/api/production-logs', productionLogRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/reports', reportRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
