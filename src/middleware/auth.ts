import type { NextFunction, Request, Response } from 'express';

import { User } from '../models/User.js';
import { verifyToken, type TokenScope } from '../utils/tokens.js';

export interface AuthUser {
  id: string;
  username: string;
  scope: TokenScope;
  /** Token expiry, seconds since the epoch. */
  exp?: number;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

const unauthorized = (res: Response) =>
  res.status(401).json({ message: 'Session expired. Please sign in again.', code: 'SESSION_EXPIRED' });

/**
 * Accepts a Bearer token of one of the given scopes. Also checks that the account still exists and that the
 * password hasn't been changed since the token was issued (changing it signs every other device out).
 */
export function requireScope(...scopes: TokenScope[]) {
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) {
      res.status(401).json({ message: 'Authentication required', code: 'AUTH_REQUIRED' });
      return;
    }

    try {
      const claims = verifyToken(token);
      if (!scopes.includes(claims.scope)) {
        unauthorized(res);
        return;
      }
      const account = await User.findById(claims.sub).select('username tokenVersion').lean();
      if (!account || account.tokenVersion !== claims.tv) {
        unauthorized(res);
        return;
      }
      req.user = { id: claims.sub, username: account.username, scope: claims.scope, exp: claims.exp };
      next();
    } catch (err) {
      // A bad or expired token is a 401; a database problem is not the caller's fault, so pass it on.
      if (err instanceof Error && ['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(err.name)) {
        unauthorized(res);
        return;
      }
      next(err);
    }
  };
}

/** A full session (issued after password AND MPIN). Used by every data route. */
export const requireAuth = requireScope('session');
