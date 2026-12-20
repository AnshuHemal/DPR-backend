import type { IncomingMessage, ServerResponse } from 'node:http';

import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';

// Created once per function instance and reused by every request that instance serves.
const app = createApp();

/** Vercel entry point: make sure the database is connected, then hand the request to Express. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    await connectDatabase();
  } catch (err) {
    console.error('[db] connection failed:', err instanceof Error ? err.message : err);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ message: 'The database is unavailable. Please try again in a moment.' }));
    return;
  }
  app(req, res);
}
