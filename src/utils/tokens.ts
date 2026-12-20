import jwt from 'jsonwebtoken';

import { env } from '../config/env.js';

/**
 * - pre:     proves the password only. Valid for 10 minutes and good for nothing except the MPIN endpoints.
 * - session: the real thing, issued only after the MPIN step.
 */
export type TokenScope = 'pre' | 'session';

export interface TokenClaims {
  sub: string;
  username: string;
  scope: TokenScope;
  /** Must match the user's current tokenVersion. */
  tv: number;
  exp?: number;
}

export function signToken(user: { id: string; username: string; tokenVersion: number }, scope: TokenScope): string {
  return jwt.sign({ username: user.username, scope, tv: user.tokenVersion }, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: (scope === 'pre' ? '10m' : env.JWT_EXPIRES_IN) as jwt.SignOptions['expiresIn'],
  });
}

export function verifyToken(token: string): TokenClaims {
  return jwt.verify(token, env.JWT_SECRET) as TokenClaims;
}

/** Expiry of a token as an ISO string. */
export function expiryOf(token: string): string | null {
  const exp = (jwt.decode(token) as { exp?: number } | null)?.exp;
  return exp ? new Date(exp * 1000).toISOString() : null;
}
