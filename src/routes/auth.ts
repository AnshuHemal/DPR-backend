import { Router, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';

import { requireAuth, requireScope, type AuthedRequest } from '../middleware/auth.js';
import { User } from '../models/User.js';
import { ensureBootstrapUser } from '../services/bootstrap.js';
import { MPIN_LOCK_MS, MPIN_MAX_ATTEMPTS, MPIN_PATTERN, isWeakMpin } from '../utils/mpinRules.js';
import { getDummyHash, hashSecret, verifySecret } from '../utils/secrets.js';
import { expiryOf, signToken } from '../utils/tokens.js';

const router = Router();

const limiter = (message: string, limit: number) =>
  rateLimit({ windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false, message: { message } });

// Per-IP guards on top of the per-account MPIN lock. (In-memory, so on serverless hosting they are best-effort;
// the account-level lock in MongoDB is the real protection.)
const loginLimiter = limiter('Too many login attempts. Try again in a few minutes.', 10);
const mpinLimiter = limiter('Too many MPIN attempts. Try again in a few minutes.', 40);

// ---------------------------------------------------------------- helpers

const mpinSchema = z
  .string({ message: 'Enter your 6-digit MPIN' })
  .regex(MPIN_PATTERN, 'The MPIN must be exactly 6 digits');

/** A new MPIN must also not be trivially guessable. */
const newMpinSchema = mpinSchema.refine((pin) => !isWeakMpin(pin), 'Choose a less obvious MPIN');

const badRequest = (res: Response, error: z.ZodError) =>
  res.status(400).json({ message: error.issues[0]?.message ?? 'Invalid request' });

/** The real session: only handed out once the password AND the MPIN have both been proven. */
function sessionResponse(user: { _id: { toString(): string }; username: string; tokenVersion: number }) {
  const token = signToken({ id: user._id.toString(), username: user.username, tokenVersion: user.tokenVersion }, 'session');
  return { token, user: { username: user.username }, expiresAt: expiryOf(token) };
}

type MpinCheck =
  | { status: 'ok' }
  | { status: 'not-set' }
  | { status: 'wrong'; attemptsLeft: number }
  | { status: 'locked'; retryAfterSec: number };

/**
 * Checks an MPIN with server-side attempt limiting. An attempt is RESERVED atomically before the (slow) hash check,
 * so even a flood of parallel guesses only gets MPIN_MAX_ATTEMPTS real checks before the account is locked.
 */
async function checkMpin(userId: string, pin: string): Promise<MpinCheck> {
  const now = new Date();
  const lockedFor = (until: Date) => ({ status: 'locked', retryAfterSec: Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000)) }) as const;

  // An expired lock is cleared (and the counter restarts).
  await User.updateOne({ _id: userId, mpinLockedUntil: { $lte: now } }, { $set: { mpinFailedAttempts: 0, mpinLockedUntil: null } });

  const reserved = await User.findOneAndUpdate(
    { _id: userId, mpinLockedUntil: null, mpinFailedAttempts: { $lt: MPIN_MAX_ATTEMPTS } },
    { $inc: { mpinFailedAttempts: 1 } },
    { returnDocument: 'after' },
  ).lean();

  if (!reserved) {
    const current = await User.findById(userId).select('mpinLockedUntil mpinFailedAttempts').lean();
    if (current?.mpinLockedUntil && current.mpinLockedUntil > now) return lockedFor(current.mpinLockedUntil);
    // Attempts used up but the lock wasn't written yet (the request that used the last one is still running).
    const until = new Date(Date.now() + MPIN_LOCK_MS);
    await User.updateOne({ _id: userId, mpinLockedUntil: null, mpinFailedAttempts: { $gte: MPIN_MAX_ATTEMPTS } }, { $set: { mpinLockedUntil: until } });
    return lockedFor(until);
  }

  if (!reserved.mpinHash) {
    await User.updateOne({ _id: userId }, { $inc: { mpinFailedAttempts: -1 } }); // nothing was guessed; give it back
    return { status: 'not-set' };
  }

  if (await verifySecret(pin, reserved.mpinHash)) {
    await User.updateOne({ _id: userId }, { $set: { mpinFailedAttempts: 0 } });
    return { status: 'ok' };
  }

  const attemptsLeft = MPIN_MAX_ATTEMPTS - reserved.mpinFailedAttempts;
  if (attemptsLeft <= 0) {
    const until = new Date(Date.now() + MPIN_LOCK_MS);
    await User.updateOne({ _id: userId }, { $set: { mpinLockedUntil: until } });
    return lockedFor(until);
  }
  return { status: 'wrong', attemptsLeft };
}

/** Sends the failure for a non-ok MPIN check. 403 (not 401) so the app never mistakes it for an expired session. */
function sendMpinFailure(res: Response, check: Exclude<MpinCheck, { status: 'ok' }>) {
  switch (check.status) {
    case 'wrong':
      return res.status(403).json({
        message: `Incorrect MPIN. ${check.attemptsLeft} ${check.attemptsLeft === 1 ? 'attempt' : 'attempts'} left.`,
        code: 'WRONG_MPIN',
        attemptsLeft: check.attemptsLeft,
      });
    case 'locked': {
      const minutes = Math.ceil(check.retryAfterSec / 60);
      return res.status(423).json({
        message: `Too many incorrect attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
        code: 'MPIN_LOCKED',
        retryAfterSec: check.retryAfterSec,
      });
    }
    case 'not-set':
      return res.status(409).json({ message: 'No MPIN is set for this account yet.', code: 'MPIN_NOT_SET' });
  }
}

// ---------------------------------------------------------------- step 1: password

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

/**
 * Checks the username and password against MongoDB. Does NOT start a session: it returns what the app must do next
 * (create an MPIN, or enter the existing one) plus a short-lived "pre" token that only the MPIN endpoints accept.
 */
router.post('/login', loginLimiter, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);
  const { username, password } = parsed.data;

  try {
    await ensureBootstrapUser();
    const user = await User.findOne({ usernameKey: username.toLowerCase() });
    // Always do one hash check, even for unknown users, so timing doesn't reveal which usernames exist.
    const ok = await verifySecret(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !ok) {
      res.status(401).json({ message: 'Invalid username or password', code: 'INVALID_CREDENTIALS' });
      return;
    }

    const preToken = signToken({ id: user.id, username: user.username, tokenVersion: user.tokenVersion }, 'pre');
    res.json({ stage: user.mpinHash ? 'mpin-verify' : 'mpin-setup', preToken, user: { username: user.username } });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- step 2: MPIN

const pinBody = z.object({ mpin: mpinSchema });

/** First time on this account: create the MPIN. Completes the sign-in. */
router.post('/mpin/setup', mpinLimiter, requireScope('pre'), async (req: AuthedRequest, res, next) => {
  const parsed = z.object({ mpin: newMpinSchema }).safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);

  try {
    const user = await User.findOneAndUpdate(
      { _id: req.user!.id, mpinHash: null },
      { $set: { mpinHash: await hashSecret(parsed.data.mpin), mpinFailedAttempts: 0, mpinLockedUntil: null } },
      { returnDocument: 'after' },
    );
    if (!user) {
      res.status(409).json({ message: 'An MPIN is already set. Enter it to continue.', code: 'MPIN_ALREADY_SET' });
      return;
    }
    res.json(sessionResponse(user));
  } catch (err) {
    next(err);
  }
});

/**
 * Enter the MPIN. With the "pre" token (right after the password) this completes the sign-in; with a session token
 * (app reopened) it unlocks the app. Either way a fresh session token comes back.
 */
router.post('/mpin/verify', mpinLimiter, requireScope('pre', 'session'), async (req: AuthedRequest, res, next) => {
  const parsed = pinBody.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);

  try {
    const check = await checkMpin(req.user!.id, parsed.data.mpin);
    if (check.status !== 'ok') return sendMpinFailure(res, check);
    const user = await User.findById(req.user!.id);
    if (!user) {
      res.status(401).json({ message: 'Session expired. Please sign in again.', code: 'SESSION_EXPIRED' });
      return;
    }
    res.json(sessionResponse(user));
  } catch (err) {
    next(err);
  }
});

/** Change the MPIN while signed in (needs the current one). */
router.post('/mpin/change', mpinLimiter, requireAuth, async (req: AuthedRequest, res, next) => {
  const parsed = z.object({ currentMpin: mpinSchema, newMpin: newMpinSchema }).safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);

  try {
    const check = await checkMpin(req.user!.id, parsed.data.currentMpin);
    if (check.status !== 'ok') return sendMpinFailure(res, check);
    await User.updateOne(
      { _id: req.user!.id },
      { $set: { mpinHash: await hashSecret(parsed.data.newMpin), mpinFailedAttempts: 0, mpinLockedUntil: null } },
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Forgot the MPIN: the password was just proven (that's what the "pre" token is), so set a new MPIN. This also lifts
 * a lock and completes the sign-in.
 */
router.post('/mpin/reset', mpinLimiter, requireScope('pre'), async (req: AuthedRequest, res, next) => {
  const parsed = z.object({ newMpin: newMpinSchema }).safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);

  try {
    const user = await User.findByIdAndUpdate(
      req.user!.id,
      { $set: { mpinHash: await hashSecret(parsed.data.newMpin), mpinFailedAttempts: 0, mpinLockedUntil: null } },
      { returnDocument: 'after' },
    );
    if (!user) {
      res.status(401).json({ message: 'Session expired. Please sign in again.', code: 'SESSION_EXPIRED' });
      return;
    }
    res.json(sessionResponse(user));
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- account

/** Change the password. Every other signed-in device is signed out; this one gets a fresh session. */
router.post('/password/change', loginLimiter, requireAuth, async (req: AuthedRequest, res, next) => {
  const parsed = z
    .object({
      currentPassword: z.string().min(1, 'Enter your current password'),
      newPassword: z.string().min(8, 'The new password must be at least 8 characters').max(128, 'The new password is too long'),
    })
    .safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error);
  const { currentPassword, newPassword } = parsed.data;

  try {
    const user = await User.findById(req.user!.id);
    if (!user || !(await verifySecret(currentPassword, user.passwordHash))) {
      res.status(403).json({ message: 'Your current password is incorrect.', code: 'WRONG_PASSWORD' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ message: 'Choose a password different from the current one.' });
      return;
    }
    user.passwordHash = await hashSecret(newPassword);
    user.tokenVersion += 1;
    await user.save();
    res.json(sessionResponse(user));
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  const exp = req.user?.exp;
  res.json({ user: { username: req.user?.username }, expiresAt: exp ? new Date(exp * 1000).toISOString() : null });
});

export default router;
