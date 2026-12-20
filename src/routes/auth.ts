import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';

import { env } from '../config/env.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { secureCompare } from '../utils/secureCompare.js';

const router = Router();

// Brute-force protection: 10 attempts / 15 min per IP.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Try again in a few minutes.' },
});

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

router.post('/login', loginLimiter, (req, res) => {
  const result = loginSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ message: result.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }

  const { username, password } = result.data;
  // Evaluate both so timing doesn't reveal which field was wrong.
  const userOk = secureCompare(username, env.ADMIN_USERNAME);
  const passOk = secureCompare(password, env.ADMIN_PASSWORD);

  if (!userOk || !passOk) {
    res.status(401).json({ message: 'Invalid username or password' });
    return;
  }

  const token = jwt.sign({ sub: env.ADMIN_USERNAME }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });

  res.json({ token, user: { username: env.ADMIN_USERNAME } });
});

router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  const exp = req.user?.exp;
  res.json({ user: { username: req.user?.sub }, expiresAt: exp ? new Date(exp * 1000).toISOString() : null });
});

export default router;
