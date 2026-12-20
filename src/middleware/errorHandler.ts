import type { NextFunction, Request, Response } from 'express';

const TRANSIENT_DB_ERRORS = new Set([
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoServerSelectionError',
  'MongoTopologyClosedError',
  'MongoPoolClearedError',
  'MongooseServerSelectionError',
]);

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ message: 'Route not found' });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  console.error('[error]', err);
  // A dropped/slow database connection is temporary: say so (503) so the app retries instead of giving up.
  if (err instanceof Error && TRANSIENT_DB_ERRORS.has(err.name)) {
    res.status(503).json({ message: 'The database is busy. Please try again in a moment.' });
    return;
  }
  res.status(500).json({ message: 'Something went wrong. Please try again.' });
}
