import { Router } from 'express';

import { isDatabaseConnected } from '../config/db.js';

const router = Router();

router.get('/', (_req, res) => {
  const db = isDatabaseConnected();
  res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'degraded', database: db ? 'connected' : 'disconnected' });
});

export default router;
